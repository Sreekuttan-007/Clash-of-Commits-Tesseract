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
import { SEVERITY_LABEL, SKIP_LABEL } from "./domain";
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

/** One line of plain English per contract event, for the live feed. */
export function describeEvent(entry: ActivityEntry, label: (address: Address) => string = shortAddress): Description | undefined {
  const a = entry.args;
  const who = (v: unknown) => label(v as Address);
  // Event args arrive untyped; ids, depths and repo ids are integers (bigint or number).
  const num = (v: unknown) => (typeof v === "bigint" || typeof v === "number" ? v.toString() : "?");
  switch (entry.name) {
    case "EventAccepted":
      return {
        icon: Webhook,
        tone: "cyan",
        text: `Verified ${Number(a.kind) === 1 ? "security advisory" : `${SEVERITY_LABEL[Number(a.severity)]} release`} for repository ${num(a.repoId)} (signed by oracle ${who(a.signer)})`,
      };
    case "CommitmentCreated":
      return { icon: FilePlus2, tone: "neutral", text: `Commitment #${num(a.id)} created and escrowed by ${who(a.funder)}${Number(a.status) === 0 ? ", awaiting approval" : ""}` };
    case "SubscriberApproved":
      return { icon: BadgeCheck, tone: "cyan", text: `Subscription #${num(a.id)} approved by ${who(a.approver)}` };
    case "CommitmentTriggered":
      return { icon: Zap, tone: "amber", text: `Commitment #${num(a.id)} triggered${Number(a.depth) > 0 ? ` (cascade depth ${num(a.depth)})` : ""}` };
    case "CommitmentExecuted":
      return { icon: CircleCheck, tone: "ok", text: `Commitment #${num(a.id)} paid ${wei(a.amount)} to ${who(a.recipient)}${Number(a.depth) > 0 ? ` (cascade depth ${num(a.depth)})` : ""}` };
    case "CommitmentSkipped":
      return { icon: SkipForward, tone: "neutral", text: `Commitment #${num(a.id)} skipped: ${SKIP_LABEL[Number(a.reason)]}` };
    case "FixSubmitted":
      return { icon: GitPullRequest, tone: "violet", text: `${who(a.claimant)} submitted a fix for #${num(a.id)}` };
    case "FixRejected":
      return { icon: XCircle, tone: "bad", text: `Fix for #${num(a.id)} rejected by ${who(a.rejecter)}` };
    case "ApprovalRecorded":
      return { icon: ThumbsUp, tone: "ok", text: `${who(a.approver)} approved the fix for #${num(a.commitmentId)}` };
    case "CommitmentPaused":
      return { icon: PauseCircle, tone: "amber", text: `Grant #${num(a.id)} paused by the CVE circuit breaker; ${wei(a.redirected)} lent to patch bounty #${num(a.patchId)}` };
    case "CommitmentResumed":
      return { icon: PlayCircle, tone: "cyan", text: `Grant #${num(a.id)} resumed after patch #${num(a.patchId)}` };
    case "CommitmentDrained":
      return { icon: CircleSlash, tone: "neutral", text: `Grant #${num(a.id)} fully lent to patch #${num(a.patchId)}; nothing left to resume` };
    case "CommitmentRefunded":
      return { icon: Undo2, tone: "neutral", text: `Commitment #${num(a.id)} refunded ${wei(a.amount)} to ${who(a.funder)} after expiry` };
    case "CommitmentCancelled":
      return { icon: Undo2, tone: "neutral", text: `Commitment #${num(a.id)} cancelled; ${wei(a.amount)} returned` };
    case "HookCalled":
      return { icon: ArrowRightLeft, tone: a.ok ? "ok" : "bad", text: `Grant hook for #${num(a.id)} ${a.ok ? "ran" : "failed (payout unaffected)"}` };
    case "Withdrawn":
      return { icon: Coins, tone: "ok", text: `${who(a.account)} withdrew ${wei(a.amount)}` };
    default:
      return entry.name === "UpstreamEventHandled" ? { icon: RadioTower, tone: "neutral", text: "Engine notified" } : { icon: Hourglass, tone: "neutral", text: entry.name };
  }
}
