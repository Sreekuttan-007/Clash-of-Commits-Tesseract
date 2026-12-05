import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionKind, Status, TriggerKind, type Ecosystem } from "./domain";
import { fetchExplanation, nodeFacts } from "./explain";

const A = "0x01" as const;
const B = "0x02" as const;
const ZERO = "0x0000000000000000000000000000000000000000" as const;

const eco: Ecosystem = {
  projects: [
    { id: A, name: "lib-a", repoId: 1n, maintainers: [] },
    { id: B, name: "app-b", repoId: 2n, maintainers: [] },
  ],
  dependencies: [{ downstream: B, upstream: A }],
  commitments: [
    {
      id: 7,
      projectId: B,
      funder: ZERO,
      trigger: TriggerKind.UpstreamEvent,
      source: A,
      parentId: null,
      action: ActionKind.Bounty,
      status: Status.Open,
      amount: 10n ** 18n,
      escrow: 10n ** 18n,
      beneficiary: ZERO,
      payee: A,
      expiry: 0,
      createdAt: 0,
      eventKind: 0,
      minSeverity: 2,
    },
  ],
};

describe("nodeFacts", () => {
  it("describes a project's neighbours and escrow", () => {
    const facts = nodeFacts(eco, `p:${B}`);
    expect(facts).toContain("Project app-b.");
    expect(facts).toContain("Depends on: lib-a.");
    expect(facts).toContain("1 commitment(s)");
  });

  it("describes a commitment's trigger and status", () => {
    const facts = nodeFacts(eco, "c:7");
    expect(facts).toContain("migration bounty for app-b");
    expect(facts).toContain("release of lib-a at Major severity or worse");
    expect(facts).toContain("Status: Open.");
  });

  it("caps long project names", () => {
    const long = { ...eco, projects: [{ ...eco.projects[0]!, name: "x".repeat(500) }, eco.projects[1]!] };
    expect(nodeFacts(long, `p:${A}`)!.length).toBeLessThan(200);
  });

  it("returns undefined for an unknown node", () => {
    expect(nodeFacts(eco, "c:99")).toBeUndefined();
  });
});

describe("fetchExplanation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the helper's text", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ text: "Hi" }))),
    );
    expect(await fetchExplanation("http://r", "facts")).toBe("Hi");
  });

  it("falls back to undefined when the helper is off", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 503 })),
    );
    expect(await fetchExplanation("http://r", "facts")).toBeUndefined();
  });
});
