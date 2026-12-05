import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionKind, Status, TriggerKind, type Ecosystem } from "@/lib/domain";
import type { ActivityEntry } from "./activity";
import { SETTLE_MS, useLiveCascade } from "./useLiveCascade";

const ZERO = "0x0000000000000000000000000000000000000000" as const;
const eco: Ecosystem = {
  projects: [
    { id: "0xaa", name: "lib-a", repoId: 1n, maintainers: [] },
    { id: "0xbb", name: "b", repoId: 2n, maintainers: [] },
  ],
  dependencies: [{ downstream: "0xbb", upstream: "0xaa" }],
  commitments: [0, 1].map((id) => ({
    id,
    projectId: "0xbb" as const,
    funder: ZERO,
    trigger: id === 0 ? TriggerKind.UpstreamEvent : TriggerKind.CommitmentExecuted,
    source: "0xaa" as const,
    parentId: id === 0 ? null : 0,
    action: ActionKind.Bounty,
    status: Status.Open,
    amount: 1n,
    escrow: 1n,
    beneficiary: ZERO,
    payee: "0xaa" as const,
    expiry: 0,
    createdAt: 0,
    eventKind: 0,
    minSeverity: 0,
  })),
};
const entry = (name: string, id: number, logIndex: number): ActivityEntry => ({
  id: `0x1-${logIndex}`,
  name,
  args: { id: BigInt(id), depth: id, amount: 1n },
  txHash: "0x1",
  blockNumber: 1n,
  logIndex,
  timestamp: 0,
  seenAt: Date.now(),
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useLiveCascade", () => {
  it("plays a new cascade once its events settle, and not again for the same events", () => {
    const play = vi.fn();
    const first = [entry("CommitmentTriggered", 0, 1)];
    const { rerender } = renderHook(({ e }) => useLiveCascade(e, eco, play), { initialProps: { e: first } });
    expect(play).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS);
    });
    expect(play).toHaveBeenCalledTimes(1);
    rerender({ e: [...first] });
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS);
    });
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("plays again in full when late events of the same transaction arrive", () => {
    const play = vi.fn();
    const { rerender } = renderHook(({ e }) => useLiveCascade(e, eco, play), {
      initialProps: { e: [entry("CommitmentTriggered", 0, 1)] },
    });
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS);
    });
    rerender({ e: [entry("CommitmentTriggered", 0, 1), entry("CommitmentExecuted", 1, 2)] });
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS);
    });
    expect(play).toHaveBeenCalledTimes(2);
    expect((play.mock.calls[1]![0] as { steps: unknown[] }).steps).toHaveLength(2);
  });

  it("ignores events loaded with the page", () => {
    const play = vi.fn();
    renderHook(() => useLiveCascade([{ ...entry("CommitmentTriggered", 0, 1), seenAt: undefined }], eco, play));
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS);
    });
    expect(play).not.toHaveBeenCalled();
  });
});
