import { describe, expect, it } from "vitest";
import type { Cascade, CascadeStep } from "@/lib/cascade";
import { LEVEL_GAP_MS, MAX_PLAYBACK_MS, TAIL_MS, scheduleCascade } from "./cascadePlayer";

const step = (commitmentId: number, depth: number): CascadeStep => ({
  commitmentId,
  depth,
  parentId: null,
  kind: "paid",
  amountWei: 1n,
  projectId: "0xaa",
});
const cascade = (steps: CascadeStep[]): Cascade => ({ sourceProjectId: "0xaa", steps, totalWei: 0n, mode: "preview" });

describe("scheduleCascade", () => {
  it("starts steps at the same depth together, one gap per level", () => {
    const s = scheduleCascade(cascade([step(0, 0), step(1, 0), step(2, 1), step(3, 2)]));
    expect(s.startMs).toEqual([0, 0, LEVEL_GAP_MS, LEVEL_GAP_MS * 2]);
    expect(s.levels).toBe(3);
    expect(s.durationMs).toBe(LEVEL_GAP_MS * 2 + TAIL_MS);
  });

  it("keeps a 12-level cascade within the cap", () => {
    const s = scheduleCascade(cascade(Array.from({ length: 12 }, (_, i) => step(i, i))));
    expect(s.durationMs).toBeLessThanOrEqual(MAX_PLAYBACK_MS);
    expect(s.startMs[11]).toBeGreaterThan(s.startMs[10]!);
  });

  it("starts a new level when the depth changes back", () => {
    const s = scheduleCascade(cascade([step(0, 0), step(2, 1), step(0, 0)]));
    expect(s.startMs).toEqual([0, LEVEL_GAP_MS, LEVEL_GAP_MS * 2]);
  });
});
