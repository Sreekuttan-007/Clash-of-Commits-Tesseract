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

export interface Description {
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
  switch (entry.name) {
    case "EventAccepted":
      return {
        icon: Webhook,
        tone: "cyan",
        text: `Verified ${Number(a.kind) === 1 ? "security advisory" : `${SEVERITY_LABEL[Number(a.severity)]} release`} for repository ${a.repoId} (signed by oracle ${who(a.signer)})`,
      };
    case "CommitmentCreated":
      return { icon: FilePlus2, tone: "neutral", text: `Commitment #${a.id} created and escrowed by ${who(a.funder)}${Number(a.status) === 0 ? ", awaiting approval" : ""}` };
    case "SubscriberApproved":
      return { icon: BadgeCheck, tone: "cyan", text: `Subscription #${a.id} approved by ${who(a.approver)}` };
    case "CommitmentTriggered":
      return { icon: Zap, tone: "amber", text: `Commitment #${a.id} triggered${Number(a.depth) > 0 ? ` (cascade depth ${a.depth})` : ""}` };
    case "CommitmentExecuted":
      return { icon: CircleCheck, tone: "ok", text: `Commitment #${a.id} paid ${wei(a.amount)} to ${who(a.recipient)}${Number(a.depth) > 0 ? ` (cascade depth ${a.depth})` : ""}` };
    case "CommitmentSkipped":
      return { icon: SkipForward, tone: "neutral", text: `Commitment #${a.id} skipped: ${SKIP_LABEL[Number(a.reason)]}` };
    case "FixSubmitted":
      return { icon: GitPullRequest, tone: "violet", text: `${who(a.claimant)} submitted a fix for #${a.id}` };
    case "FixRejected":
      return { icon: XCircle, tone: "bad", text: `Fix for #${a.id} rejected by ${who(a.rejecter)}` };
    case "ApprovalRecorded":
      return { icon: ThumbsUp, tone: "ok", text: `${who(a.approver)} approved the fix for #${a.commitmentId}` };
    case "CommitmentPaused":
      return { icon: PauseCircle, tone: "amber", text: `Grant #${a.id} paused by the CVE circuit breaker; ${wei(a.redirected)} lent to patch bounty #${a.patchId}` };
    case "CommitmentResumed":
      return { icon: PlayCircle, tone: "cyan", text: `Grant #${a.id} resumed after patch #${a.patchId}` };
    case "CommitmentDrained":
      return { icon: CircleSlash, tone: "neutral", text: `Grant #${a.id} fully lent to patch #${a.patchId}; nothing left to resume` };
    case "CommitmentRefunded":
      return { icon: Undo2, tone: "neutral", text: `Commitment #${a.id} refunded ${wei(a.amount)} to ${who(a.funder)} after expiry` };
    case "CommitmentCancelled":
      return { icon: Undo2, tone: "neutral", text: `Commitment #${a.id} cancelled; ${wei(a.amount)} returned` };
    case "HookCalled":
      return { icon: ArrowRightLeft, tone: a.ok ? "ok" : "bad", text: `Grant hook for #${a.id} ${a.ok ? "ran" : "failed (payout unaffected)"}` };
    case "Withdrawn":
      return { icon: Coins, tone: "ok", text: `${who(a.account)} withdrew ${wei(a.amount)}` };
    default:
      return entry.name === "UpstreamEventHandled" ? { icon: RadioTower, tone: "neutral", text: "Engine notified" } : { icon: Hourglass, tone: "neutral", text: entry.name };
  }
}
