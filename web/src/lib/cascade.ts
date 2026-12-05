import type { Hex } from "viem";
import type { ActivityEntry } from "@/hooks/activity";
import { StepKind, TriggerKind, type Ecosystem } from "./domain";

/** One thing that happens to one commitment during a cascade. */
export type CascadeKind = "opened" | "paid" | "paused" | "resumed" | "drained" | "skipped";

export interface CascadeStep {
  commitmentId: number;
  /** The commitment whose payout set this one off, when that one is part of the same cascade. */
  parentId: number | null;
  /** 0 = set off directly by the upstream event. */
  depth: number;
  kind: CascadeKind;
  amountWei: bigint;
  projectId: Hex;
}

export interface Cascade {
  sourceProjectId: Hex;
  steps: CascadeStep[];
  /** ETH that actually pays out (paid steps only). */
  totalWei: bigint;
  mode: "live" | "preview";
  /** For a live cascade, the transaction it came from, so it plays once. */
  txHash?: Hex;
}

/** A step returned by the BlastRadius contract's `preview`. */
interface PreviewStep {
  id: bigint;
  depth: number;
  kind: number;
  amount: bigint;
}

const PREVIEW_KIND: Record<number, CascadeKind> = {
  [StepKind.Triggered]: "opened",
  [StepKind.Executed]: "paid",
  [StepKind.Paused]: "paused",
  [StepKind.Resumed]: "resumed",
  [StepKind.Drained]: "drained",
  [StepKind.Skipped]: "skipped",
};

const EVENT_KIND: Record<string, CascadeKind> = {
  CommitmentTriggered: "opened",
  CommitmentExecuted: "paid",
  CommitmentPaused: "paused",
  CommitmentResumed: "resumed",
  CommitmentDrained: "drained",
  CommitmentSkipped: "skipped",
};

type Draft = Omit<CascadeStep, "parentId" | "projectId">;

/** Attaches project and parent from chain state, drops steps for commitments it does not know. */
function finish(
  drafts: Draft[],
  eco: Ecosystem,
  sourceProjectId: Hex | undefined,
  mode: Cascade["mode"],
): Cascade | null {
  const byId = new Map(eco.commitments.map((c) => [c.id, c]));
  const known = drafts.filter((d) => byId.has(d.commitmentId));
  if (known.length === 0) return null;
  const inCascade = new Set(known.map((d) => d.commitmentId));

  const steps = known.map((d): CascadeStep => {
    const c = byId.get(d.commitmentId)!;
    const parent = c.trigger === TriggerKind.CommitmentExecuted ? c.parentId : null;
    return { ...d, projectId: c.projectId, parentId: parent !== null && inCascade.has(parent) ? parent : null };
  });

  // The upstream of the first directly-triggered commitment is where the cascade starts.
  const root = steps.map((s) => byId.get(s.commitmentId)!).find((c) => c.trigger === TriggerKind.UpstreamEvent);
  const source = sourceProjectId ?? root?.source ?? steps[0]!.projectId;
  const totalWei = steps.filter((s) => s.kind === "paid").reduce((sum, s) => sum + s.amountWei, 0n);
  return { sourceProjectId: source, steps, totalWei, mode };
}

/** The dry run: what the contract says an upstream event would do, in order. */
export function cascadeFromPreview(
  steps: readonly PreviewStep[],
  eco: Ecosystem,
  sourceProjectId: Hex,
): Cascade | null {
  const drafts = steps.map((s): Draft => ({
    commitmentId: Number(s.id),
    depth: s.depth,
    kind: PREVIEW_KIND[s.kind] ?? "skipped",
    amountWei: s.amount,
  }));
  return finish(drafts, eco, sourceProjectId, "preview");
}

/**
 * The real thing: lifecycle events that arrived in the last `windowMs`, from the most recent
 * transaction, oldest first. Events loaded with the page (no `seenAt`) never replay.
 */
export function cascadeFromActivity(
  entries: readonly ActivityEntry[] | undefined,
  eco: Ecosystem,
  now = Date.now(),
  windowMs = 6_000,
): Cascade | null {
  const fresh = (entries ?? []).filter(
    (e) => e.seenAt !== undefined && now - e.seenAt <= windowMs && e.name in EVENT_KIND,
  );
  if (fresh.length === 0) return null;
  const latest = fresh.reduce((a, b) =>
    b.blockNumber > a.blockNumber || (b.blockNumber === a.blockNumber && b.logIndex > a.logIndex) ? b : a,
  );
  const ordered = fresh
    .filter((e) => e.txHash === latest.txHash)
    .sort((a, b) =>
      a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1,
    );

  const byId = new Map(eco.commitments.map((c) => [c.id, c]));
  let depth = 0;
  const drafts = ordered.map((e): Draft => {
    const id = Number(e.args.id);
    if (e.args.depth !== undefined) depth = Number(e.args.depth); // events without a depth inherit the last one
    const amount = e.args.amount !== undefined ? BigInt(e.args.amount as bigint) : (byId.get(id)?.amount ?? 0n);
    return { commitmentId: id, depth, kind: EVENT_KIND[e.name]!, amountWei: amount };
  });
  const cascade = finish(drafts, eco, undefined, "live");
  return cascade && { ...cascade, txHash: latest.txHash };
}

/**
 * Identifies what a live cascade has shown so far. Events of one transaction can arrive in several
 * batches; when more steps of the same transaction turn up, the signature changes and it plays again
 * in full.
 */
export function cascadeSignature(cascade: Cascade): string {
  return `${cascade.txHash ?? "preview"}:${cascade.steps.length}`;
}
