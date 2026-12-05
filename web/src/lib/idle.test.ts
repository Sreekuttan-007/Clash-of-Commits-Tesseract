import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useIdle } from "./idle";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useIdle", () => {
  it("waits for the browser's idle callback", () => {
    let run: (() => void) | undefined;
    vi.stubGlobal("requestIdleCallback", (fn: () => void) => ((run = fn), 1));
    const cancel = vi.fn();
    vi.stubGlobal("cancelIdleCallback", cancel);
    const { result, unmount } = renderHook(() => useIdle());
    expect(result.current).toBe(false);
    act(() => {
      run?.();
    });
    expect(result.current).toBe(true);
    unmount(); // while the stub is still installed
    expect(cancel).toHaveBeenCalledWith(1);
  });

  it("falls back to a short timer where idle callbacks do not exist", () => {
    vi.useFakeTimers();
    // Simulate a browser without requestIdleCallback (jsdom may or may not define it).
    const saved = Object.getOwnPropertyDescriptor(window, "requestIdleCallback");
    Reflect.deleteProperty(window, "requestIdleCallback");
    const { result } = renderHook(() => useIdle());
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(result.current).toBe(true);
    if (saved) Object.defineProperty(window, "requestIdleCallback", saved);
  });
});
