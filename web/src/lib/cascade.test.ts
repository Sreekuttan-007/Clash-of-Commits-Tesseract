import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "@/hooks/activity";
import { cascadeFromActivity, cascadeFromPreview, cascadeSignature } from "./cascade";
import { ActionKind, Status, StepKind, TriggerKind, type Commitment, type Ecosystem } from "./domain";

const UP = "0xaa" as const;
const B = "0xbb" as const;
const C = "0xcc" as const;
const ZERO = "0x0000000000000000000000000000000000000000" as const;

const commitment = (id: number, projectId: `0x${string}`, parentId: number | null): Commitment => ({
  id,
  projectId,
  funder: ZERO,
  trigger: parentId === null ? TriggerKind.UpstreamEvent : TriggerKind.CommitmentExecuted,
  source: UP,
  parentId,
  action: ActionKind.Bounty,
  status: Status.Open,
  amount: BigInt(id + 1) * 10n ** 17n,
  escrow: BigInt(id + 1) * 10n ** 17n,
  beneficiary: ZERO,
  payee: UP,
  expiry: 0,
  createdAt: 0,
  eventKind: 0,
  minSeverity: 0,
});

// A diamond: 0 and 1 fire from the upstream, 2 cascades from 0, 3 from 2.
const eco: Ecosystem = {
  projects: [UP, B, C].map((id, i) => ({ id, name: `p${i}`, repoId: BigInt(i), maintainers: [] })),
  dependencies: [
    { downstream: B, upstream: UP },
    { downstream: C, upstream: UP },
  ],
  commitments: [commitment(0, B, null), commitment(1, C, null), commitment(2, B, 0), commitment(3, C, 2)],
};

const step = (id: number, depth: number, kind: number, amount = 10n ** 17n) => ({
  id: BigInt(id),
  depth,
  kind,
  amount,
});

describe("cascadeFromPreview", () => {
  it("keeps the contract's order, kinds and depths, and links parents inside the cascade", () => {
    const c = cascadeFromPreview(
      [
        step(0, 0, StepKind.Triggered),
        step(1, 0, StepKind.Skipped),
        step(0, 0, StepKind.Executed),
        step(2, 1, StepKind.Executed),
        step(3, 2, StepKind.Executed),
      ],
      eco,
      UP,
    )!;
    expect(c.mode).toBe("preview");
    expect(c.sourceProjectId).toBe(UP);
    expect(c.steps.map((s) => [s.commitmentId, s.depth, s.kind])).toEqual([
      [0, 0, "opened"],
      [1, 0, "skipped"],
      [0, 0, "paid"],
      [2, 1, "paid"],
      [3, 2, "paid"],
    ]);
    expect(c.steps.map((s) => s.parentId)).toEqual([null, null, null, 0, 2]);
    expect(c.steps[3]!.projectId).toBe(B);
  });

  it("sums only paid steps", () => {
    const c = cascadeFromPreview(
      [step(0, 0, StepKind.Triggered, 5n), step(0, 0, StepKind.Executed, 7n), step(2, 1, StepKind.Executed, 3n)],
      eco,
      UP,
    )!;
    expect(c.totalWei).toBe(10n);
  });

  it("returns null for an empty preview and drops unknown commitments", () => {
    expect(cascadeFromPreview([], eco, UP)).toBeNull();
    expect(cascadeFromPreview([step(99, 0, StepKind.Executed)], eco, UP)).toBeNull();
    expect(
      cascadeFromPreview([step(99, 0, StepKind.Executed), step(0, 0, StepKind.Executed)], eco, UP)!.steps,
    ).toHaveLength(1);
  });

  it("leaves a parent out when the parent did not take part", () => {
    const c = cascadeFromPreview([step(3, 2, StepKind.Executed)], eco, UP)!;
    expect(c.steps[0]!.parentId).toBeNull();
  });
});

const entry = (
  name: string,
  args: Record<string, unknown>,
  logIndex: number,
  { seenAt, tx = "0x01" }: { seenAt: number | undefined; tx?: string },
): ActivityEntry => ({
  id: `${tx}-${logIndex}`,
  name,
  args,
  txHash: tx as `0x${string}`,
  blockNumber: 5n,
  logIndex,
  timestamp: 0,
  seenAt,
});

describe("cascadeFromActivity", () => {
  const now = 100_000;

  it("orders the latest transaction's events oldest first and inherits depth", () => {
    const entries = [
      entry("CommitmentExecuted", { id: 2n, amount: 3n, depth: 1 }, 3, { seenAt: now - 100 }),
      entry("CommitmentPaused", { id: 1n }, 2, { seenAt: now - 100 }),
      entry("CommitmentTriggered", { id: 0n, depth: 0 }, 1, { seenAt: now - 100 }),
      entry("EventAccepted", {}, 0, { seenAt: now - 100 }),
    ];
    const c = cascadeFromActivity(entries, eco, now)!;
    expect(c.mode).toBe("live");
    expect(c.steps.map((s) => [s.commitmentId, s.depth, s.kind])).toEqual([
      [0, 0, "opened"],
      [1, 0, "paused"],
      [2, 1, "paid"],
    ]);
    expect(c.sourceProjectId).toBe(UP);
    expect(c.totalWei).toBe(3n);
  });

  it("ignores events loaded with the page or older than the window", () => {
    expect(
      cascadeFromActivity(
        [entry("CommitmentExecuted", { id: 0n, amount: 1n, depth: 0 }, 1, { seenAt: undefined })],
        eco,
        now,
      ),
    ).toBeNull();
    expect(
      cascadeFromActivity(
        [entry("CommitmentExecuted", { id: 0n, amount: 1n, depth: 0 }, 1, { seenAt: now - 7_000 })],
        eco,
        now,
      ),
    ).toBeNull();
  });

  it("only takes the most recent transaction", () => {
    const c = cascadeFromActivity(
      [
        entry("CommitmentTriggered", { id: 0n, depth: 0 }, 1, { seenAt: now - 50, tx: "0x01" }),
        entry("CommitmentTriggered", { id: 1n, depth: 0 }, 9, { seenAt: now - 10, tx: "0x02" }),
      ],
      eco,
      now,
    )!;
    expect(c.steps.map((s) => s.commitmentId)).toEqual([1]);
  });
});

describe("cascadeSignature", () => {
  const now = 100_000;
  it("changes when more events of the same transaction arrive", () => {
    const first = cascadeFromActivity(
      [entry("CommitmentTriggered", { id: 0n, depth: 0 }, 1, { seenAt: now - 100 })],
      eco,
      now,
    )!;
    const later = cascadeFromActivity(
      [
        entry("CommitmentTriggered", { id: 0n, depth: 0 }, 1, { seenAt: now - 100 }),
        entry("CommitmentExecuted", { id: 2n, amount: 3n, depth: 1 }, 2, { seenAt: now - 10 }),
      ],
      eco,
      now,
    )!;
    expect(cascadeSignature(first)).not.toBe(cascadeSignature(later));
    expect(cascadeSignature(later)).toBe(cascadeSignature({ ...later }));
  });
});
