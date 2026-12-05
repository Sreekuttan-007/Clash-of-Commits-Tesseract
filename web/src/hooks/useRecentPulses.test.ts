import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityEntry } from "./activity";
import { useRecentPulses } from "./useRecentPulses";

const fired = (id: number, seenAt: number): ActivityEntry => ({
  id: `0x1-${id}`,
  name: "CommitmentTriggered",
  args: { id: BigInt(id), depth: 0 },
  txHash: "0x1",
  blockNumber: 1n,
  logIndex: id,
  timestamp: 0,
  seenAt,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => vi.useRealTimers());

describe("useRecentPulses", () => {
  it("keeps the same array while nothing changes, so the graph does not rebuild", () => {
    const entries = [fired(0, 1_000_000)];
    const { result, rerender } = renderHook(({ e }) => useRecentPulses(e), { initialProps: { e: entries } });
    const first = result.current;
    rerender({ e: [...entries] });
    expect(result.current).toBe(first);
    expect(first.map((f) => f.id)).toEqual([0]);
  });

  it("clears a pulse once it is older than the window, then stops ticking", () => {
    const { result } = renderHook(() => useRecentPulses([fired(0, 1_000_000)]));
    expect(result.current).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(result.current).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not tick at all when nothing is pulsing", () => {
    renderHook(() => useRecentPulses([]));
    expect(vi.getTimerCount()).toBe(0);
  });
});
