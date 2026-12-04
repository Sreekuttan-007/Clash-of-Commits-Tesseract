import { keccak256, toBytes, type Address, type Hex } from "viem";

/** Mirrors contracts/src/Types.sol. Keep in sync; the Foundry tests pin the numbering. */
export const Status = {
  PendingApproval: 0,
  Open: 1,
  Triggered: 2,
  Submitted: 3,
  Paused: 4,
  Executed: 5,
  Refunded: 6,
  Drained: 7,
} as const;
export type Status = (typeof Status)[keyof typeof Status];

export const ActionKind = { Bounty: 0, Grant: 1, PatchBounty: 2 } as const;
export type ActionKind = (typeof ActionKind)[keyof typeof ActionKind];

export const TriggerKind = { UpstreamEvent: 0, CommitmentExecuted: 1 } as const;
export type TriggerKind = (typeof TriggerKind)[keyof typeof TriggerKind];

export const EventKind = { Release: 0, Advisory: 1 } as const;
export type EventKind = (typeof EventKind)[keyof typeof EventKind];

export const Severity = { Patch: 0, Minor: 1, Major: 2, Critical: 3 } as const;
export type Severity = (typeof Severity)[keyof typeof Severity];

export const StepKind = { Triggered: 0, Executed: 1, Paused: 2, Resumed: 3, Drained: 4, Skipped: 5 } as const;
export type StepKind = (typeof StepKind)[keyof typeof StepKind];

export const SkipReason = { ConditionNotMet: 0, Expired: 1, Paused: 2, DepthLimit: 3, BudgetExhausted: 4 } as const;
export type SkipReason = (typeof SkipReason)[keyof typeof SkipReason];

export const SEVERITY_LABEL = ["Patch", "Minor", "Major", "Critical"] as const;
export const ACTION_LABEL = ["migration bounty", "grant", "patch bounty"] as const;
export const SKIP_LABEL = [
  "condition not met",
  "expired",
  "paused by the circuit breaker",
  "depth limit reached",
  "step budget exhausted",
] as const;

export interface Project {
  id: Hex;
  name: string;
  repoId: bigint;
  maintainers: Address[];
}

export interface Dependency {
  downstream: Hex;
  upstream: Hex;
}

export interface Commitment {
  id: number;
  projectId: Hex;
  funder: Address;
  trigger: TriggerKind;
  /** Upstream project id, or the parent commitment id as a number when `trigger` is a cascade. */
  source: Hex;
  parentId: number | null;
  action: ActionKind;
  status: Status;
  amount: bigint;
  escrow: bigint;
  beneficiary: Address;
  payee: Hex;
  expiry: number;
  createdAt: number;
  eventKind: EventKind | null;
  minSeverity: Severity | null;
}

export interface Ecosystem {
  projects: Project[];
  dependencies: Dependency[];
  commitments: Commitment[];
}

/** The on-chain project id for a repository full name, as used by the seed script. */
export const projectIdOf = (fullName: string): Hex => keccak256(toBytes(fullName));

export const ZERO_ADDRESS: Address = "0x0000000000000000000000000000000000000000";

/** True while a commitment can still move money. */
export const isLive = (status: Status): boolean =>
  status !== Status.Executed && status !== Status.Refunded && status !== Status.Drained;

/** Short project name for chips: `acme/project-b` -> `project-b`. */
export const shortName = (name: string): string => name.split("/").at(-1) ?? name;
