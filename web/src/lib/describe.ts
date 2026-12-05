import {
  ArrowRightLeft,
  BadgeCheck,
  CircleCheck,
  CircleSlash,
  Coins,
  FilePlus2,
  GitPullRequest,
  Hourglass,
  PauseCircle,
  PlayCircle,
  RadioTower,
  SkipForward,
  ThumbsUp,
  Undo2,
  Webhook,
  XCircle,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { Tone } from "@/components/ui/badgeVariants";
import type { ActivityEntry } from "@/hooks/activity";
import { EventKind, SEVERITY_LABEL, SKIP_LABEL, Status } from "./domain";
import { formatEth, shortAddress } from "./format";
import type { Address } from "viem";

interface Description {
  icon: LucideIcon;
  tone: Tone;
  text: string;
}

/** Event names that are accounting detail rather than something a person did or saw. */
export const HIDDEN_EVENTS = new Set(["Deposited", "Credited", "Redirected", "EngineBound", "UpstreamEventHandled"]);

const wei = (v: unknown) => `${formatEth(BigInt(v as bigint))} ETH`;

/** Event args arrive untyped; ids, depths and repo ids are integers (bigint or number). */
const num = (v: unknown) => (typeof v === "bigint" || typeof v === "number" ? v.toString() : "?");

/** " (cascade depth N)" for commitments set off by another commitment; empty at depth 0. */
const depthSuffix = (depth: unknown) => (Number(depth) > 0 ? ` (cascade depth ${num(depth)})` : "");

type Args = Record<string, unknown>;
type Describer = (a: Args, who: (v: unknown) => string) => Description;

/** One describer per contract event. Adding an event to the feed is one entry here. */
const DESCRIBERS: Record<string, Describer> = {
  EventAccepted: (a, who) => ({
    icon: Webhook,
    tone: "cyan",
    text: `Verified ${Number(a.kind) === EventKind.Advisory ? "security advisory" : `${SEVERITY_LABEL[Number(a.severity)]} release`} for repository ${num(a.repoId)} (signed by oracle ${who(a.signer)})`,
  }),
  CommitmentCreated: (a, who) => ({
    icon: FilePlus2,
    tone: "neutral",
    text: `Commitment #${num(a.id)} created and escrowed by ${who(a.funder)}${Number(a.status) === Status.PendingApproval ? ", awaiting approval" : ""}`,
  }),
  SubscriberApproved: (a, who) => ({
    icon: BadgeCheck,
    tone: "cyan",
    text: `Subscription #${num(a.id)} approved by ${who(a.approver)}`,
  }),
  CommitmentTriggered: (a) => ({
    icon: Zap,
    tone: "amber",
    text: `Commitment #${num(a.id)} triggered${depthSuffix(a.depth)}`,
  }),
  CommitmentExecuted: (a, who) => ({
    icon: CircleCheck,
    tone: "ok",
    text: `Commitment #${num(a.id)} paid ${wei(a.amount)} to ${who(a.recipient)}${depthSuffix(a.depth)}`,
  }),
  CommitmentSkipped: (a) => ({
    icon: SkipForward,
    tone: "neutral",
    text: `Commitment #${num(a.id)} skipped: ${SKIP_LABEL[Number(a.reason)]}`,
  }),
  FixSubmitted: (a, who) => ({
    icon: GitPullRequest,
    tone: "violet",
    text: `${who(a.claimant)} submitted a fix for #${num(a.id)}`,
  }),
  FixRejected: (a, who) => ({
    icon: XCircle,
    tone: "bad",
    text: `Fix for #${num(a.id)} rejected by ${who(a.rejecter)}`,
  }),
  ApprovalRecorded: (a, who) => ({
    icon: ThumbsUp,
    tone: "ok",
    text: `${who(a.approver)} approved the fix for #${num(a.commitmentId)}`,
  }),
  CommitmentPaused: (a) => ({
    icon: PauseCircle,
    tone: "amber",
    text: `Grant #${num(a.id)} paused by the CVE circuit breaker; ${wei(a.redirected)} lent to patch bounty #${num(a.patchId)}`,
  }),
  CommitmentResumed: (a) => ({
    icon: PlayCircle,
    tone: "cyan",
    text: `Grant #${num(a.id)} resumed after patch #${num(a.patchId)}`,
  }),
  CommitmentDrained: (a) => ({
    icon: CircleSlash,
    tone: "neutral",
    text: `Grant #${num(a.id)} fully lent to patch #${num(a.patchId)}; nothing left to resume`,
  }),
  CommitmentRefunded: (a, who) => ({
    icon: Undo2,
    tone: "neutral",
    text: `Commitment #${num(a.id)} refunded ${wei(a.amount)} to ${who(a.funder)} after expiry`,
  }),
  CommitmentCancelled: (a) => ({
    icon: Undo2,
    tone: "neutral",
    text: `Commitment #${num(a.id)} cancelled; ${wei(a.amount)} returned`,
  }),
  HookCalled: (a) => ({
    icon: ArrowRightLeft,
    tone: a.ok ? "ok" : "bad",
    text: `Grant hook for #${num(a.id)} ${a.ok ? "ran" : "failed (payout unaffected)"}`,
  }),
  Withdrawn: (a, who) => ({ icon: Coins, tone: "ok", text: `${who(a.account)} withdrew ${wei(a.amount)}` }),
  UpstreamEventHandled: () => ({ icon: RadioTower, tone: "neutral", text: "Engine notified" }),
};

/** One line of plain English per contract event, for the live feed. Unknown events show their name. */
export function describeEvent(
  entry: ActivityEntry,
  label: (address: Address) => string = shortAddress,
): Description | undefined {
  const describe = DESCRIBERS[entry.name];
  if (!describe) return { icon: Hourglass, tone: "neutral", text: entry.name };
  return describe(entry.args, (v) => label(v as Address));
}
