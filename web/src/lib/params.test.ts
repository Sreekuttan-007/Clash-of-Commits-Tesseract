import { decodeAbiParameters } from "viem";
import { describe, expect, it } from "vitest";
import { LIB_A, PROJECT_B, projects } from "@/test-fixtures";
import { ActionKind, EventKind, Severity, TriggerKind, ZERO_ADDRESS } from "./domain";
import { buildCreateParams, type BuilderForm } from "./params";

const CONDITION = "0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6" as const;
const NOW = Math.floor(new Date("2026-12-04T00:00:00Z").getTime() / 1000);

const form = (over: Partial<BuilderForm> = {}): BuilderForm => ({
  ownerId: PROJECT_B,
  trigger: TriggerKind.UpstreamEvent,
  upstreamId: LIB_A,
  parentId: "",
  eventKind: EventKind.Release,
  minSeverity: Severity.Major,
  action: ActionKind.Bounty,
  amount: "1",
  reward: "0.12",
  payeeId: LIB_A,
  expiryDate: "2027-01-01",
  ...over,
});

describe("buildCreateParams", () => {
  it("builds the call for a release-triggered bounty", () => {
    const result = buildCreateParams(form(), projects, CONDITION, NOW);
    if (!result.ok) throw new Error(result.problem);

    expect(result.value).toBe(10n ** 18n);
    expect(result.params).toMatchObject({
      projectId: PROJECT_B,
      trigger: TriggerKind.UpstreamEvent,
      source: LIB_A,
      condition: CONDITION,
      action: ActionKind.Bounty,
      beneficiary: ZERO_ADDRESS,
    });
    const [kind, severity] = decodeAbiParameters([{ type: "uint8" }, { type: "uint8" }], result.params.config);
    expect([kind, severity]).toEqual([EventKind.Release, Severity.Major]);
  });

  it("builds a cascade with the parent id as the source and no condition", () => {
    const result = buildCreateParams(
      form({ trigger: TriggerKind.CommitmentExecuted, parentId: "3" }),
      projects,
      CONDITION,
      NOW,
    );
    if (!result.ok) throw new Error(result.problem);
    expect(result.params.source).toBe(`0x${"00".repeat(31)}03`);
    expect(result.params.condition).toBe(ZERO_ADDRESS);
    expect(result.params.config).toBe("0x");
  });

  it("targets a maintainer of the funded project for a grant", () => {
    const result = buildCreateParams(form({ action: ActionKind.Grant, payeeId: LIB_A }), projects, CONDITION, NOW);
    if (!result.ok) throw new Error(result.problem);
    expect(result.params.payee).toBe(LIB_A);
    expect(result.params.beneficiary).toBe("0x90F79bf6EB2c4f870365E785982E1f101E93b906");
  });

  it("allows a patch bounty to start with no escrow of its own", () => {
    const result = buildCreateParams(
      form({ action: ActionKind.PatchBounty, eventKind: EventKind.Advisory, amount: "", reward: "0.12" }),
      projects,
      CONDITION,
      NOW,
    );
    if (!result.ok) throw new Error(result.problem);
    expect(result.value).toBe(0n);
    expect(result.params.reward).toBe(12n * 10n ** 16n);
  });

  it.each([
    ["no owner", form({ ownerId: "" }), /project that makes/i],
    ["zero amount", form({ amount: "0" }), /amount greater than zero/i],
    ["garbage amount", form({ amount: "abc" }), /amount greater than zero/i],
    ["negative amount", form({ amount: "-1" }), /amount greater than zero/i],
    ["past expiry", form({ expiryDate: "2020-01-01" }), /future/i],
    ["cascade without parent", form({ trigger: TriggerKind.CommitmentExecuted }), /commitment to follow/i],
    [
      "patch bounty on a release",
      form({ action: ActionKind.PatchBounty, eventKind: EventKind.Release }),
      /security advisory/i,
    ],
    [
      "escrow above the reward",
      form({ action: ActionKind.PatchBounty, eventKind: EventKind.Advisory, amount: "1", reward: "0.5" }),
      /cannot exceed/i,
    ],
  ])("explains the problem: %s", (_name, input, message) => {
    const result = buildCreateParams(input, projects, CONDITION, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem).toMatch(message);
  });
});
