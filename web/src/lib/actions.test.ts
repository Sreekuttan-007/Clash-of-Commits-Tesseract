import { describe, expect, it } from "vitest";
import type { useViewer } from "@/hooks/viewer";
import { availableActions } from "./actions";
import { Status } from "./domain";
import { ecosystem } from "@/test-fixtures";

type Viewer = ReturnType<typeof useViewer>;
const viewer = (over: Partial<Record<keyof Viewer, unknown>> = {}) =>
  ({
    isFunder: () => false,
    canApproveSubscription: () => false,
    canApprove: () => false,
    isClaimant: () => false,
    approverOf: () => undefined,
    maintainedProjects: [],
    ...over,
  }) as unknown as Viewer;
const base = ecosystem.commitments[0]!;
const NOW = 1_000_000_000_000;
const at = (status: Status, expiredSecondsAgo?: number) => ({
  ...base,
  status,
  expiry: expiredSecondsAgo === undefined ? NOW / 1000 + 3_600 : NOW / 1000 - expiredSecondsAgo,
});

describe("availableActions", () => {
  it("offers subscription approval only to the upstream gatekeeper of a pending commitment", () => {
    expect(availableActions(at(Status.PendingApproval), viewer(), NOW).approveSubscription).toBe(false);
    expect(
      availableActions(at(Status.PendingApproval), viewer({ canApproveSubscription: () => true }), NOW)
        .approveSubscription,
    ).toBe(true);
  });

  it("accepts a PR while triggered, but not after expiry", () => {
    expect(availableActions(at(Status.Triggered), viewer(), NOW).submitPr).toBe(true);
    expect(availableActions(at(Status.Triggered, 1), viewer(), NOW).submitPr).toBe(false);
  });

  it("shows the review step for submitted fixes", () => {
    expect(availableActions(at(Status.Submitted), viewer(), NOW).review).toBe(true);
  });

  it("lets only the funder cancel before triggering, and refund after expiry", () => {
    const funder = viewer({ isFunder: () => true });
    expect(availableActions(at(Status.Open), funder, NOW).cancel).toBe(true);
    expect(availableActions(at(Status.Open), viewer(), NOW).cancel).toBe(false);
    expect(availableActions(at(Status.Triggered, 10), funder, NOW).refund).toBe(true);
    expect(availableActions(at(Status.Triggered), funder, NOW).refund).toBe(false);
  });

  it("offers nothing on a finished commitment", () => {
    expect(
      Object.values(availableActions(at(Status.Executed, 10), viewer({ isFunder: () => true }), NOW)).some(Boolean),
    ).toBe(false);
  });
});
