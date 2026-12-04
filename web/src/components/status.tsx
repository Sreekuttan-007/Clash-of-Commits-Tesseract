import {
  CheckCircle2,
  CircleDot,
  CircleSlash,
  GitPullRequest,
  Hourglass,
  PauseCircle,
  Undo2,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { Status } from "@/lib/domain";

export interface StatusMeta {
  label: string;
  icon: LucideIcon;
  tone: Tone;
  /** What the status means, for tooltips and the table view. */
  hint: string;
}

/** Colour, icon and label together: status never relies on colour alone. */
export const STATUS_META: Record<Status, StatusMeta> = {
  [Status.PendingApproval]: { label: "Awaiting approval", icon: Hourglass, tone: "amber", hint: "Waiting for the gatekeeper to approve this subscription" },
  [Status.Open]: { label: "Armed", icon: CircleDot, tone: "cyan", hint: "Waiting for its trigger" },
  [Status.Triggered]: { label: "Triggered", icon: Zap, tone: "amber", hint: "Bounty open for claims" },
  [Status.Submitted]: { label: "Fix submitted", icon: GitPullRequest, tone: "violet", hint: "Waiting for a maintainer's approval" },
  [Status.Paused]: { label: "Paused", icon: PauseCircle, tone: "amber", hint: "Paused by the CVE circuit breaker" },
  [Status.Executed]: { label: "Paid out", icon: CheckCircle2, tone: "ok", hint: "Escrow released" },
  [Status.Refunded]: { label: "Refunded", icon: Undo2, tone: "neutral", hint: "Escrow returned to the funder" },
  [Status.Drained]: { label: "Drained", icon: CircleSlash, tone: "neutral", hint: "All escrow was redirected to the patch bounty" },
};

export function StatusBadge({ status }: { status: Status }) {
  const { label, icon: Icon, tone, hint } = STATUS_META[status];
  return (
    <Badge tone={tone} title={hint}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </Badge>
  );
}
