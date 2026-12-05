import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cascade } from "@/lib/cascade";
import { HOLD_MS, RESULT_MS, useCascadePlayer } from "./cascadePlayer";

const cascade = (id: number): Cascade => ({
  sourceProjectId: "0xaa",
  mode: "preview",
  totalWei: 1n,
  steps: [{ commitmentId: id, parentId: null, depth: 0, kind: "paid", amountWei: 1n, projectId: "0xbb" }],
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useCascadePlayer", () => {
  it("plays, holds the result, then returns to the plain graph", () => {
    const { result } = renderHook(() => useCascadePlayer());
    act(() => {
      result.current.play(cascade(1));
    });
    const duration = result.current.state!.schedule.durationMs;
    expect(result.current.state?.cascade.steps[0]?.commitmentId).toBe(1);
    act(() => {
      vi.advanceTimersByTime(duration + HOLD_MS + RESULT_MS);
    });
    expect(result.current.state).toBeNull();
  });

  it("queues a cascade that arrives mid-play and plays it next", () => {
    const { result } = renderHook(() => useCascadePlayer());
    act(() => {
      result.current.play(cascade(1));
      result.current.play(cascade(2));
    });
    expect(result.current.state?.cascade.steps[0]?.commitmentId).toBe(1);
    act(() => {
      vi.advanceTimersByTime(result.current.state!.schedule.durationMs + HOLD_MS);
    });
    expect(result.current.state?.cascade.steps[0]?.commitmentId).toBe(2);
  });

  it("replays mid-playback with a fresh key, and dismiss clears everything", () => {
    const { result } = renderHook(() => useCascadePlayer());
    act(() => {
      result.current.play(cascade(1));
    });
    const firstKey = result.current.state!.key;
    act(() => {
      vi.advanceTimersByTime(5);
      result.current.replay();
    });
    expect(result.current.state!.key).not.toBe(firstKey);
    act(() => {
      result.current.dismiss();
    });
    expect(result.current.state).toBeNull();
  });
});
