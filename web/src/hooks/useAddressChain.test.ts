import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PASTE_STEP_MS, PULSE_MS, useAddressChain } from "./useAddressChain";

const ADDRESS = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useAddressChain", () => {
  it("links blocks in step with typed characters", () => {
    const { result } = renderHook(() => useAddressChain(20, false));
    const typed = "0x90F79bf6EB"; // 10 of 40 hex characters, one keystroke at a time
    for (let i = 1; i <= typed.length; i++)
      act(() => {
        result.current.type(typed.slice(0, i));
      });
    expect(result.current.hex).toBe(10);
    expect(result.current.shown).toBe(5);
    expect(result.current.ready).toBe(false);
  });

  it("assembles a pasted address one block at a time, then pulses, then is ready", () => {
    const { result } = renderHook(() => useAddressChain(20, false));
    act(() => {
      result.current.type(ADDRESS);
    }); // a jump of 42 characters reads as a paste
    expect(result.current.shown).toBe(0);
    act(() => {
      vi.advanceTimersByTime(PASTE_STEP_MS * 10);
    });
    expect(result.current.shown).toBeGreaterThan(5);
    expect(result.current.shown).toBeLessThan(20);
    act(() => {
      vi.advanceTimersByTime(PASTE_STEP_MS * 12);
    });
    expect(result.current.shown).toBe(20);
    expect(result.current.pulseKey).not.toBeNull();
    expect(result.current.ready).toBe(false);
    act(() => {
      vi.advanceTimersByTime(PULSE_MS);
    });
    expect(result.current.ready).toBe(true);
  });

  it("snaps straight to the result with reduced motion", () => {
    const { result } = renderHook(() => useAddressChain(20, true));
    act(() => {
      result.current.fill(ADDRESS);
    });
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(result.current.shown).toBe(20);
    expect(result.current.ready).toBe(true);
  });

  it("flags an invalid address only after the field is left", () => {
    const { result } = renderHook(() => useAddressChain(20, false));
    act(() => {
      result.current.type("0x12zz");
    });
    expect(result.current.showError).toBe(false);
    act(() => {
      result.current.blur();
    });
    expect(result.current.showError).toBe(true);
    expect(result.current.ready).toBe(false);
  });

  it("is no longer ready when the address is edited away", () => {
    const { result } = renderHook(() => useAddressChain(20, true));
    act(() => {
      result.current.fill(ADDRESS);
    });
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(result.current.ready).toBe(true);
    act(() => {
      result.current.type(ADDRESS.slice(0, 30));
    });
    expect(result.current.ready).toBe(false);
  });
});
