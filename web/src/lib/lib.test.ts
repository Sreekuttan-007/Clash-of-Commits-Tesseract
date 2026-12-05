import { BaseError, ContractFunctionRevertedError } from "viem";
import { describe, expect, it } from "vitest";
import { ecosystem, LIB_A, PROJECT_B, PROJECT_C } from "@/test-fixtures";
import { ActionKind, EventKind, Severity, TriggerKind } from "./domain";
import { explainError } from "./errors";
import { formatEth, relativeTime, shortAddress } from "./format";
import { buildGraph } from "./graph";
import { isHttpUrl } from "./pr";
import { buildSentence } from "./sentence";

describe("formatEth", () => {
  it("trims trailing zeros and limits decimals", () => {
    expect(formatEth(10n ** 18n)).toBe("1");
    expect(formatEth(1_500_000_000_000_000_000n)).toBe("1.5");
    expect(formatEth(50_000_000_000_000_000n)).toBe("0.05");
    expect(formatEth(123_456_789_000_000_000n)).toBe("0.1234");
    expect(formatEth(0n)).toBe("0");
  });
});

describe("relativeTime", () => {
  it("speaks in the past and the future", () => {
    expect(relativeTime(1_000 - 300, 1_000)).toBe("5 minutes ago");
    expect(relativeTime(1_000 + 3 * 86_400, 1_000)).toBe("in 3 days");
    expect(relativeTime(1_000, 1_000)).toBe("now");
  });
  it("shortens addresses", () => {
    expect(shortAddress("0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65")).toBe("0x15d3…6A65");
  });
});

describe("buildSentence", () => {
  const base = {
    trigger: TriggerKind.UpstreamEvent,
    sourceName: "lib-a",
    eventKind: EventKind.Release,
    minSeverity: Severity.Major,
    action: ActionKind.Bounty,
    amountWei: 10n ** 18n,
    expiryDate: new Date("2027-01-15T00:00:00Z"),
  } as const;

  it("reads as WHEN / IF / THEN in plain English", () => {
    const text = buildSentence(base);
    expect(text).toContain("WHEN lib-a publishes a Major release or worse");
    expect(text).toContain("IF the signed event is verified on-chain");
    expect(text).toContain("THEN open a 1 ETH migration bounty");
    expect(text).toContain("after 2027-01-15");
  });

  it("describes cascades, grants and patch bounties", () => {
    expect(buildSentence({ ...base, trigger: TriggerKind.CommitmentExecuted, sourceName: "#0" })).toContain(
      "WHEN commitment #0 pays out",
    );
    expect(buildSentence({ ...base, action: ActionKind.Grant, payeeName: "lib-a" })).toContain(
      "pay 1 ETH to a maintainer of lib-a",
    );
    const patch = buildSentence({
      ...base,
      eventKind: EventKind.Advisory,
      action: ActionKind.PatchBounty,
      rewardWei: 12n * 10n ** 16n,
    });
    expect(patch).toContain("security advisory");
    expect(patch).toContain("0.12 ETH patch bounty");
  });
});

describe("explainError", () => {
  it("turns a decoded contract error into advice", () => {
    const reverted = Object.assign(
      Object.create(ContractFunctionRevertedError.prototype) as ContractFunctionRevertedError,
      {
        data: { errorName: "SelfApproval" },
        walk(fn: (e: unknown) => boolean) {
          return fn(this) ? this : null;
        },
      },
    );
    const error = Object.assign(Object.create(BaseError.prototype) as BaseError, {
      shortMessage: "x",
      walk: (fn: (e: unknown) => boolean) => (fn(reverted) ? reverted : null),
    });
    expect(explainError(error)).toMatch(/cannot approve your own fix/i);
  });
  it("falls back gracefully", () => {
    expect(explainError(new Error("boom"))).toBe("boom");
    expect(explainError("weird")).toBe("Something went wrong.");
  });
});

describe("isHttpUrl", () => {
  it("accepts only http(s) URLs, so nothing like javascript: is ever linked", () => {
    expect(isHttpUrl("https://github.com/acme/project-b/pull/7")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("not a url")).toBe(false);
  });
});

describe("buildGraph", () => {
  const empty = { affectedCommitments: new Set<number>(), affectedProjects: new Set<string>() };

  it("puts the upstream library above its dependents and links the cascade", () => {
    const { nodes, edges } = buildGraph(ecosystem, empty, []);
    const y = (id: string) => nodes.find((n) => n.id === `p:${id}`)!.position.y;
    expect(y(LIB_A)).toBeLessThan(y(PROJECT_B));
    expect(y(PROJECT_B)).toBe(y(PROJECT_C));
    expect(edges.some((e) => e.id === "fire:1" && e.source === "c:0" && e.target === "c:1")).toBe(true);
    expect(edges.some((e) => e.id === "fire:0" && e.source === `p:${LIB_A}`)).toBe(true);
  });

  it("pulses the edge into a commitment that just fired, later for deeper levels", () => {
    const { edges } = buildGraph(ecosystem, empty, [{ id: 1, depth: 2, seenAt: 123 }]);
    const edge = edges.find((e) => e.id === "fire:1");
    expect(edge?.data).toEqual({ pulseKey: 123, delayMs: 900 });
  });

  it("draws a cascade commitment with no recorded parent from its source project", () => {
    const orphan = { ...ecosystem.commitments[1]!, parentId: null };
    const eco = { ...ecosystem, commitments: [orphan] };
    const { edges } = buildGraph(eco, empty, []);
    expect(edges.find((e) => e.id === `fire:${orphan.id}`)?.source).toBe(`p:${orphan.source}`);
  });

  it("marks nodes the blast radius preview touches", () => {
    const { nodes } = buildGraph(
      ecosystem,
      { ...empty, affectedCommitments: new Set([0]), affectedProjects: new Set([PROJECT_B]) },
      [],
    );
    expect(nodes.find((n) => n.id === "c:0")?.data.affected).toBe(true);
    expect(nodes.find((n) => n.id === "c:1")?.data.affected).toBe(false);
    expect(nodes.find((n) => n.id === `p:${PROJECT_B}`)?.data.affected).toBe(true);
  });
});
