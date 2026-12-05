import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "@/hooks/activity";
import { HIDDEN_EVENTS, describeEvent } from "./describe";

const ALICE = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const entry = (name: string, args: Record<string, unknown>): ActivityEntry => ({
  id: `0x1-${name}`,
  name,
  args,
  txHash: "0x1",
  blockNumber: 1n,
  logIndex: 0,
  timestamp: 0,
});
const label = () => "alice";

describe("describeEvent", () => {
  const cases: [string, Record<string, unknown>, RegExp, string][] = [
    [
      "EventAccepted",
      { kind: 0, severity: 3, repoId: 1001n, signer: ALICE },
      /Verified Critical release for repository 1001/,
      "cyan",
    ],
    ["EventAccepted", { kind: 1, severity: 3, repoId: 1001n, signer: ALICE }, /Verified security advisory/, "cyan"],
    [
      "CommitmentCreated",
      { id: 2n, funder: ALICE, status: 0 },
      /Commitment #2 created and escrowed by alice, awaiting approval/,
      "neutral",
    ],
    ["SubscriberApproved", { id: 1n, approver: ALICE }, /Subscription #1 approved by alice/, "cyan"],
    ["CommitmentTriggered", { id: 4n, depth: 2n }, /Commitment #4 triggered \(cascade depth 2\)/, "amber"],
    [
      "CommitmentExecuted",
      { id: 0n, amount: 10n ** 18n, recipient: ALICE, depth: 0n },
      /Commitment #0 paid 1 ETH to alice$/,
      "ok",
    ],
    ["CommitmentSkipped", { id: 3n, reason: 0 }, /Commitment #3 skipped: condition not met/, "neutral"],
    ["FixSubmitted", { id: 0n, claimant: ALICE }, /alice submitted a fix for #0/, "violet"],
    ["FixRejected", { id: 0n, rejecter: ALICE }, /Fix for #0 rejected by alice/, "bad"],
    ["ApprovalRecorded", { commitmentId: 0n, approver: ALICE }, /alice approved the fix for #0/, "ok"],
    [
      "CommitmentPaused",
      { id: 2n, redirected: 5n * 10n ** 16n, patchId: 4n },
      /Grant #2 paused .* 0\.05 ETH lent to patch bounty #4/,
      "amber",
    ],
    ["CommitmentResumed", { id: 2n, patchId: 4n }, /Grant #2 resumed after patch #4/, "cyan"],
    ["CommitmentDrained", { id: 2n, patchId: 4n }, /Grant #2 fully lent to patch #4/, "neutral"],
    [
      "CommitmentRefunded",
      { id: 1n, amount: 10n ** 17n, funder: ALICE },
      /refunded 0\.1 ETH to alice after expiry/,
      "neutral",
    ],
    ["CommitmentCancelled", { id: 1n, amount: 10n ** 17n }, /Commitment #1 cancelled; 0\.1 ETH returned/, "neutral"],
    ["HookCalled", { id: 1n, ok: true }, /Grant hook for #1 ran/, "ok"],
    ["HookCalled", { id: 1n, ok: false }, /failed \(payout unaffected\)/, "bad"],
    ["Withdrawn", { account: ALICE, amount: 2n * 10n ** 18n }, /alice withdrew 2 ETH/, "ok"],
  ];

  it.each(cases)("%s reads as a plain sentence", (name, args, text, tone) => {
    const d = describeEvent(entry(name, args), label);
    expect(d?.text).toMatch(text);
    expect(d?.tone).toBe(tone);
  });

  it("falls back to the event name for anything unknown, with a friendly line for engine notices", () => {
    expect(describeEvent(entry("SomethingNew", {}), label)?.text).toBe("SomethingNew");
    expect(describeEvent(entry("UpstreamEventHandled", {}), label)?.text).toBe("Engine notified");
  });

  it("shows a placeholder rather than garbage when an id is missing", () => {
    expect(describeEvent(entry("CommitmentResumed", { patchId: 4n }), label)?.text).toContain("#?");
  });

  it("hides bookkeeping events from the feed", () => {
    for (const name of ["Deposited", "Credited", "Redirected", "EngineBound", "UpstreamEventHandled"])
      expect(HIDDEN_EVENTS.has(name)).toBe(true);
  });
});
