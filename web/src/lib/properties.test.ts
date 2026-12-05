import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_PLAYBACK_MS, scheduleCascade } from "@/hooks/cascadePlayer";
import type { Cascade, CascadeKind, CascadeStep } from "./cascade";
import { cascadeSignature } from "./cascade";
import { particleSize, signalRipple } from "./cascadeGraph";
import { ADDRESS_HEX_LENGTH, addressProgress, isPasteJump, linkedBlocks } from "./chainProgress";

// Property-based tests: each invariant is checked against many generated inputs, not a few examples.

const hexChar = fc.constantFrom(..."0123456789abcdefABCDEF".split(""));
const hexString = (max: number) => fc.array(hexChar, { maxLength: max }).map((cs) => cs.join(""));

describe("address progress (properties)", () => {
  it("stays within 0..1 for any input", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const p = addressProgress(s);
        return p >= 0 && p <= 1;
      }),
    );
  });

  it("never decreases as more hex characters are typed", () => {
    fc.assert(
      fc.property(hexString(60), (hex) => {
        let last = -1;
        for (let i = 0; i <= hex.length; i++) {
          const p = addressProgress(`0x${hex.slice(0, i)}`);
          if (p < last) return false;
          last = p;
        }
        return true;
      }),
    );
  });

  it("reaches exactly 1 at a full address", () => {
    const fullAddress = fc
      .array(hexChar, { minLength: ADDRESS_HEX_LENGTH, maxLength: ADDRESS_HEX_LENGTH })
      .map((cs) => cs.join(""));
    fc.assert(fc.property(fullAddress, (hex) => addressProgress(`0x${hex}`) === 1));
  });

  it("links a whole number of blocks between 0 and the total", () => {
    fc.assert(
      fc.property(fc.double({ min: -2, max: 3, noNaN: true }), fc.integer({ min: 1, max: 64 }), (p, total) => {
        const n = linkedBlocks(p, total);
        return Number.isInteger(n) && n >= 0 && n <= total;
      }),
    );
  });

  it("treats only jumps of more than 8 characters as a paste", () => {
    fc.assert(fc.property(fc.string(), fc.string(), (a, b) => isPasteJump(a, a + b) === b.length > 8));
  });
});

const steps = fc.array(
  fc.record({
    commitmentId: fc.nat(50),
    depth: fc.nat(15),
    kind: fc.constantFrom<CascadeKind[]>("opened", "paid", "paused", "resumed", "drained", "skipped"),
    amountWei: fc.bigInt({ min: 0n, max: 10n ** 21n }),
  }),
  { minLength: 1, maxLength: 40 },
);
const cascadeOf = (s: Omit<CascadeStep, "parentId" | "projectId">[]): Cascade => ({
  sourceProjectId: "0xaa",
  mode: "preview",
  totalWei: 0n,
  steps: s.map((x) => ({ ...x, parentId: null, projectId: "0xbb" })),
});

describe("cascade schedule (properties)", () => {
  it("never starts a step before the one listed before it", () => {
    fc.assert(
      fc.property(steps, (s) => {
        const { startMs } = scheduleCascade(cascadeOf(s));
        return startMs.every((t, i) => i === 0 || t >= startMs[i - 1]!);
      }),
    );
  });

  it("starts steps at the same consecutive depth together", () => {
    fc.assert(
      fc.property(steps, (s) => {
        const { startMs } = scheduleCascade(cascadeOf(s));
        return s.every((step, i) => i === 0 || step.depth !== s[i - 1]!.depth || startMs[i] === startMs[i - 1]);
      }),
    );
  });

  it("always finishes within the playback cap, however deep the cascade", () => {
    fc.assert(fc.property(steps, (s) => scheduleCascade(cascadeOf(s)).durationMs <= MAX_PLAYBACK_MS));
  });

  it("gives a cascade the same signature until its step count changes", () => {
    fc.assert(
      fc.property(steps, (s) => {
        const c = { ...cascadeOf(s), txHash: "0x01" as const };
        return (
          cascadeSignature(c) === cascadeSignature({ ...c }) &&
          cascadeSignature(c) !== cascadeSignature({ ...c, steps: c.steps.slice(1) })
        );
      }),
    );
  });
});

describe("particle size (properties)", () => {
  it("stays within 2-8 particles and 2-5 px, growing with the amount", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 10n ** 24n }), fc.bigInt({ min: 0n, max: 10n ** 24n }), (a, b) => {
        const [lo, hi] = a <= b ? [particleSize(a), particleSize(b)] : [particleSize(b), particleSize(a)];
        return (
          lo.count >= 2 &&
          hi.count <= 8 &&
          lo.width >= 2 &&
          hi.width <= 5 &&
          lo.count <= hi.count &&
          lo.width <= hi.width
        );
      }),
    );
  });
});

describe("dependency signal (properties)", () => {
  const graph = fc
    .array(fc.tuple(fc.nat(9), fc.nat(9)), { maxLength: 25 })
    .map((pairs) =>
      pairs.filter(([a, b]) => a !== b).map(([a, b], i) => ({ id: `e${i}`, source: `n${a}`, target: `n${b}` })),
    );

  /** The other end of an edge from `node`, or undefined when the edge does not touch it. */
  const otherEnd = (e: { source: string; target: string }, node: string) =>
    e.source === node ? e.target : e.target === node ? e.source : undefined;

  /** Reference breadth-first distances, written independently of the code under test. */
  function referenceDistances(edges: readonly { source: string; target: string }[], origin: string) {
    const dist = new Map([[origin, 0]]);
    const queue = [origin];
    while (queue.length) {
      const node = queue.shift()!;
      for (const other of edges.map((e) => otherEnd(e, node))) {
        if (other === undefined || dist.has(other)) continue;
        dist.set(other, dist.get(node)! + 1);
        queue.push(other);
      }
    }
    return dist;
  }

  it("reaches each node at its shortest hop distance, and only through real edges", () => {
    fc.assert(
      fc.property(graph, fc.nat(9), (edges, start) => {
        const origin = `n${start}`;
        const ripple = signalRipple(edges, origin, 1);
        const dist = referenceDistances(edges, origin);
        const sameDistances = [...dist].every(([n, d]) => ripple.hops.get(n) === d) && ripple.hops.size === dist.size;
        const edgesValid = [...ripple.edges.keys()].every((id) => edges.some((e) => e.id === id));
        return sameDistances && edgesValid;
      }),
    );
  });
});

it("fast-check runs many cases per property by default", () => {
  expect(fc.readConfigureGlobal().numRuns ?? 100).toBeGreaterThanOrEqual(100);
});
