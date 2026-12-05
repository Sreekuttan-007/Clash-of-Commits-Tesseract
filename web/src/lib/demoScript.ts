import { type ActivityEntry, type Ecosystem, Status } from "./domain";

/**
 * The guided demo, as data. Each step says what to show and what to say, what the app should do
 * when the presenter clicks Run, and how to tell from chain state that the step has happened.
 * Steps are checked against the chain (not ticked on click), so the guide always matches reality,
 * even if the presenter does a step by hand instead.
 */

/** Seeded demo commitments (see contracts/script/SeedDemo.s.sol). */
export const DEMO = {
  migrationBountyB: 0,
  migrationBountyC: 1,
  grantFromB: 2,
  grantFromC: 3,
  patchBounty: 4,
} as const;

/** The seeded demo accounts a step can act as. */
export type Persona = "lib-a maintainer" | "project-b maintainer" | "project-c maintainer" | "Contributor";

export type DemoAction =
  | { kind: "acknowledge" }
  | { kind: "preview" }
  | { kind: "webhook"; event: "release" | "advisory" }
  | { kind: "submitFix"; persona: Persona; commitmentId: number; prUrl: string }
  | { kind: "approveFix"; persona: Persona; commitmentId: number }
  | { kind: "withdraw"; persona: Persona };

/** What a step can be checked against. `acknowledged` holds steps done in the UI only (no chain trace). */
export interface DemoState {
  ecosystem: Ecosystem | undefined;
  activity: readonly ActivityEntry[] | undefined;
  acknowledged: ReadonlySet<string>;
}

/** One step of the guided demo. */
export interface DemoStep {
  id: string;
  title: string;
  /** The talk track: one or two sentences the presenter can say while it runs. */
  say: string;
  action: DemoAction;
  done: (state: DemoState) => boolean;
}

/** A story told in steps: the release cascade or the security advisory. */
export interface DemoTrack {
  id: "release" | "advisory";
  title: string;
  summary: string;
  steps: readonly DemoStep[];
}

const statusOf = (state: DemoState, id: number): Status | undefined => state.ecosystem?.commitments[id]?.status;
const isOneOf = (state: DemoState, id: number, statuses: readonly Status[]) => {
  const status = statusOf(state, id);
  return status !== undefined && statuses.includes(status);
};
const acknowledged = (id: string) => (state: DemoState) => state.acknowledged.has(id);

/** Reached the "fix submitted" stage or beyond. */
const SUBMITTED_OR_LATER: readonly Status[] = [Status.Submitted, Status.Executed];
const TRIGGERED_OR_LATER: readonly Status[] = [Status.Triggered, ...SUBMITTED_OR_LATER];

export const RELEASE_TRACK: DemoTrack = {
  id: "release",
  title: "Release cascade",
  summary: "A breaking upstream release funds the migration work downstream, and payouts cascade.",
  steps: [
    {
      id: "tour",
      title: "Meet the ecosystem",
      say: "acme/lib-a is an upstream library; project-b and project-c depend on it. Each card below a project is a commitment: money already escrowed on-chain, waiting for a rule to fire.",
      action: { kind: "acknowledge" },
      done: acknowledged("tour"),
    },
    {
      id: "preview",
      title: "Dry-run the blast radius",
      say: "Before anything happens, the contract itself predicts the cascade: which commitments fire, in what order, and how much ETH moves. Nothing is sent.",
      action: { kind: "preview" },
      done: acknowledged("preview"),
    },
    {
      id: "release",
      title: "lib-a ships a breaking release",
      say: "GitHub sends a signed webhook. The relayer checks the HMAC, an oracle key signs the event (EIP-712), and the contract verifies it before anything moves. project-b's migration bounty opens.",
      action: { kind: "webhook", event: "release" },
      done: (s) => isOneOf(s, DEMO.migrationBountyB, TRIGGERED_OR_LATER),
    },
    {
      id: "pr-b",
      title: "A contributor fixes project-b",
      say: "Anyone can claim the bounty by submitting the pull request that migrates project-b. Only a hash of the URL goes on-chain.",
      action: {
        kind: "submitFix",
        persona: "Contributor",
        commitmentId: DEMO.migrationBountyB,
        prUrl: "https://github.com/acme/project-b/pull/7",
      },
      done: (s) => isOneOf(s, DEMO.migrationBountyB, SUBMITTED_OR_LATER),
    },
    {
      id: "approve-b",
      title: "project-b approves: the dominoes fall",
      say: "project-b's maintainer approves the fix. In the same transaction the bounty pays, project-b's grant to lib-a pays, and project-c's migration bounty opens. That is the chain of consequences.",
      action: { kind: "approveFix", persona: "project-b maintainer", commitmentId: DEMO.migrationBountyB },
      done: (s) => isOneOf(s, DEMO.migrationBountyB, [Status.Executed]),
    },
    {
      id: "pr-c",
      title: "The contributor fixes project-c too",
      say: "The cascade opened a second bounty downstream. The same contributor claims it.",
      action: {
        kind: "submitFix",
        persona: "Contributor",
        commitmentId: DEMO.migrationBountyC,
        prUrl: "https://github.com/acme/project-c/pull/9",
      },
      done: (s) => isOneOf(s, DEMO.migrationBountyC, SUBMITTED_OR_LATER),
    },
    {
      id: "approve-c",
      title: "project-c approves: the chain completes",
      say: "project-c's maintainer approves. The bounty pays and project-c's own grant fires: one upstream release funded four payouts across the graph.",
      action: { kind: "approveFix", persona: "project-c maintainer", commitmentId: DEMO.migrationBountyC },
      done: (s) => isOneOf(s, DEMO.migrationBountyC, [Status.Executed]),
    },
    {
      id: "withdraw",
      title: "The contributor withdraws",
      say: "Payouts are pull payments: the contributor withdraws what they earned. Every wei is accounted for by the vault.",
      action: { kind: "withdraw", persona: "Contributor" },
      done: (s) => (s.activity ?? []).some((e) => e.name === "Withdrawn"),
    },
  ],
};

export const ADVISORY_TRACK: DemoTrack = {
  id: "advisory",
  title: "Security advisory",
  summary: "A CVE pauses grants to the vulnerable library and lends their escrow to a patch bounty.",
  steps: [
    {
      id: "advisory",
      title: "A security advisory hits lib-a",
      say: "A CVE is published for lib-a. The circuit breaker pauses every grant that pays lib-a and lends their escrow to a patch bounty, so money flows to the fix, not the vulnerable code.",
      action: { kind: "webhook", event: "advisory" },
      done: (s) => isOneOf(s, DEMO.patchBounty, TRIGGERED_OR_LATER),
    },
    {
      id: "pr-patch",
      title: "A contributor submits the patch",
      say: "A contributor submits the security patch to lib-a and claims the patch bounty.",
      action: {
        kind: "submitFix",
        persona: "Contributor",
        commitmentId: DEMO.patchBounty,
        prUrl: "https://github.com/acme/lib-a/pull/99",
      },
      done: (s) => isOneOf(s, DEMO.patchBounty, SUBMITTED_OR_LATER),
    },
    {
      id: "approve-patch",
      title: "lib-a approves: grants resume",
      say: "lib-a's maintainer approves the patch. The bounty pays, and the paused grants resume with whatever escrow is left.",
      action: { kind: "approveFix", persona: "lib-a maintainer", commitmentId: DEMO.patchBounty },
      done: (s) => isOneOf(s, DEMO.patchBounty, [Status.Executed]),
    },
  ],
};

export const TRACKS: readonly [DemoTrack, ...DemoTrack[]] = [RELEASE_TRACK, ADVISORY_TRACK];

/** Where a track stands: which steps are done and which one is next (undefined when finished). */
export function trackProgress(track: DemoTrack, state: DemoState) {
  const done = track.steps.map((step) => step.done(state));
  const nextIndex = done.indexOf(false);
  return { done, next: nextIndex === -1 ? undefined : track.steps[nextIndex], finished: nextIndex === -1 };
}

/** True once anything has moved on-chain, so the advisory track needs a reset first. */
export function chainHasMoved(state: DemoState): boolean {
  return (state.ecosystem?.commitments ?? []).some(
    (c) => c.status !== Status.Open && c.status !== Status.PendingApproval,
  );
}
