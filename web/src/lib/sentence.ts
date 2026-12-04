import { formatEth } from "./format";
import {
  ACTION_LABEL,
  ActionKind,
  EventKind,
  SEVERITY_LABEL,
  TriggerKind,
  type Severity,
} from "./domain";

export interface SentenceParts {
  trigger: TriggerKind;
  /** Display name of the upstream project, or `#id` of the commitment being followed. */
  sourceName: string;
  eventKind: EventKind;
  minSeverity: Severity;
  action: ActionKind;
  amountWei: bigint;
  /** Display name of the project a grant funds. */
  payeeName?: string;
  /** Patch bounty reward target, in wei. */
  rewardWei?: bigint;
  expiryDate?: Date;
}

const date = (d: Date) => d.toISOString().slice(0, 10);

/** The commitment in plain English, shown before anything is signed. */
export function buildSentence(p: SentenceParts): string {
  const when =
    p.trigger === TriggerKind.CommitmentExecuted
      ? `commitment ${p.sourceName} pays out`
      : p.eventKind === EventKind.Advisory
        ? `${p.sourceName} publishes a security advisory`
        : `${p.sourceName} publishes a ${SEVERITY_LABEL[p.minSeverity]} release or worse`;

  const iff =
    p.trigger === TriggerKind.CommitmentExecuted
      ? "nothing else needs to hold"
      : `the signed event is verified on-chain at severity ${SEVERITY_LABEL[p.minSeverity]} or higher`;

  const what = (() => {
    switch (p.action) {
      case ActionKind.Grant:
        return `pay ${formatEth(p.amountWei)} ETH to a maintainer of ${p.payeeName ?? "the funded project"}`;
      case ActionKind.PatchBounty:
        return `open a ${formatEth(p.rewardWei ?? 0n)} ETH patch bounty, topped up from grants to that project, which are paused meanwhile`;
      default:
        return `open a ${formatEth(p.amountWei)} ETH ${ACTION_LABEL[ActionKind.Bounty]} for whoever's fix a maintainer approves`;
    }
  })();

  const expiry = p.expiryDate ? `, and refund the escrow after ${date(p.expiryDate)} if nothing happened` : "";
  return `WHEN ${when}, IF ${iff}, THEN ${what}${expiry}.`;
}
