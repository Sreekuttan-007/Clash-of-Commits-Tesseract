import { describe, expect, it } from "vitest";
import { SIGNAL_HOP_MS, particleSize, signalRipple } from "./cascadeGraph";

describe("particleSize", () => {
  it("scales particles with the amount, within the limits", () => {
    expect(particleSize(0n)).toEqual({ count: 2, width: 2 });
    const small = particleSize(5n * 10n ** 16n); // 0.05 ETH
    const big = particleSize(10n ** 18n); // 1 ETH
    expect(big.count).toBeGreaterThan(small.count);
    expect(big.width).toBeGreaterThan(small.width);
    expect(particleSize(10n ** 21n)).toEqual({ count: 8, width: 5 });
  });
});

describe("signalRipple", () => {
  // up → b, up → c, b → b1 (a child commitment), c → c1
  const edges = [
    { id: "e1", source: "up", target: "b" },
    { id: "e2", source: "up", target: "c" },
    { id: "e3", source: "b", target: "b1" },
    { id: "e4", source: "c", target: "c1" },
  ];

  it("spreads down from an upstream node, hop by hop", () => {
    const r = signalRipple(edges, "up", 1);
    expect(Object.fromEntries(r.hops)).toEqual({ up: 0, b: 1, c: 1, b1: 2, c1: 2 });
    expect(r.edges.get("e3")).toEqual({ delayMs: SIGNAL_HOP_MS, reverse: false });
  });

  it("from a dependent, goes up to its parent and on to the other dependents", () => {
    const r = signalRipple(edges, "b1", 1);
    expect(Object.fromEntries(r.hops)).toEqual({ b1: 0, b: 1, up: 2, c: 3, c1: 4 });
    expect(r.edges.get("e3")).toEqual({ delayMs: 0, reverse: true });
    expect(r.edges.get("e1")!.reverse).toBe(true);
    expect(r.edges.get("e2")!.reverse).toBe(false);
  });

  it("reaches only the clicked node when it has no connections", () => {
    expect([...signalRipple(edges, "lonely", 1).hops.keys()]).toEqual(["lonely"]);
  });
});
