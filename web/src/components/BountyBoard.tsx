import { Coins, ExternalLink } from "lucide-react";
import type { Hex } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { CommitmentActions } from "@/components/CommitmentActions";
import { StatusBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ActivityEntry } from "@/hooks/activity";
import { useContracts } from "@/hooks/deployment";
import { useTx } from "@/hooks/tx";
import type { useViewer } from "@/hooks/viewer";
import { ACTION_LABEL, ActionKind, type Commitment, type Ecosystem, Status, shortName } from "@/lib/domain";
import { formatEth, shortAddress, shortHash } from "@/lib/format";
import { isHttpUrl, prUrlFor } from "@/lib/pr";

type Viewer = ReturnType<typeof useViewer>;
type NameOf = (projectId: string) => string;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const BALANCE_REFRESH_MS = 3_000;

/** Bounties someone can work on or has worked on: triggered or later, and not paused. */
const isOnBoard = (c: Commitment) =>
  (c.action === ActionKind.Bounty || c.action === ActionKind.PatchBounty) &&
  c.status >= Status.Triggered &&
  c.status !== Status.Paused;

/** The connected account's withdrawable balance and the button that pulls it. */
function WithdrawCard() {
  const { vault } = useContracts();
  const { address } = useAccount();
  const tx = useTx();
  const { data: pending } = useReadContract({
    ...vault,
    functionName: "pendingOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: BALANCE_REFRESH_MS },
  });
  const owed = pending ?? 0n;
  const withdraw = () =>
    void tx.run("Withdraw", { ...vault, functionName: "withdraw" }).catch(() => undefined /* the toast shows it */);
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
        <div>
          <p className="text-sm text-muted">Withdrawable balance</p>
          <p className="text-xl font-semibold tabular-nums">{formatEth(owed)} ETH</p>
        </div>
        <Button variant="primary" disabled={owed === 0n} onClick={withdraw}>
          <Coins className="h-4 w-4" aria-hidden /> Withdraw
        </Button>
      </CardContent>
    </Card>
  );
}

/** Subscriptions to a project the viewer maintains, waiting for their approval. */
function AwaitingApprovals({
  commitments,
  viewer,
  nameOf,
}: {
  commitments: Commitment[];
  viewer: Viewer;
  nameOf: NameOf;
}) {
  if (commitments.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Subscriptions awaiting your approval</CardTitle>
        <CardDescription>
          Only you can let these subscribe to what you maintain, so strangers cannot fill the slots.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-line/60">
          {commitments.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span>
                <strong className="font-semibold">#{c.id}</strong> from {nameOf(c.projectId)}:{" "}
                {formatEth(c.escrow || c.amount)} ETH {ACTION_LABEL[c.action]}
              </span>
              <CommitmentActions commitment={c} viewer={viewer} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** The submitted PR: a link when this browser knows the URL, else the on-chain hash. */
function PrReference({ prRef }: { prRef: Hex }) {
  const url = prUrlFor(prRef);
  return (
    <p className="text-sm">
      PR:{" "}
      {url && isHttpUrl(url) ? (
        <a
          className="inline-flex items-center gap-1 text-cyan underline underline-offset-2"
          href={url}
          target="_blank"
          rel="noreferrer noopener"
        >
          {url} <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      ) : (
        <code className="text-muted" title="Only a hash of the URL is stored on-chain">
          {shortHash(prRef)}
        </code>
      )}
    </p>
  );
}

/** One bounty: what it is for, how much is escrowed, the claimant and PR, and the viewer's actions. */
function BountyCard({ c, prRef, viewer, nameOf }: { c: Commitment; prRef?: Hex; viewer: Viewer; nameOf: NameOf }) {
  const claimed = c.status >= Status.Submitted && c.beneficiary !== ZERO_ADDRESS;
  return (
    <article className="space-y-2 py-4 first:pt-0 last:pb-0" aria-label={`Bounty ${c.id}`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">
          #{c.id} · {nameOf(c.action === ActionKind.PatchBounty ? c.source : c.projectId)} {ACTION_LABEL[c.action]}
        </h3>
        <StatusBadge status={c.status} />
      </header>
      <p className="text-sm text-muted">
        <span className="font-medium tabular-nums text-fg">{formatEth(c.escrow || c.amount)} ETH</span> escrowed by{" "}
        {nameOf(c.projectId)}
        {claimed && <> · claimant {shortAddress(c.beneficiary)}</>}
      </p>
      {prRef && <PrReference prRef={prRef} />}
      <CommitmentActions commitment={c} viewer={viewer} />
    </article>
  );
}

/** Triggered bounties: contributors submit PRs, maintainers approve or reject, recipients withdraw. */
export function BountyBoard({
  ecosystem,
  activity,
  viewer,
}: {
  ecosystem: Ecosystem | undefined;
  activity: ActivityEntry[] | undefined;
  viewer: Viewer;
}) {
  const commitments = ecosystem?.commitments ?? [];
  const bounties = commitments.filter(isOnBoard);
  const awaiting = commitments.filter((c) => c.status === Status.PendingApproval && viewer.canApproveSubscription(c));
  const nameOf: NameOf = (id) => shortName(ecosystem?.projects.find((p) => p.id === id)?.name ?? "?");
  const prRefOf = (c: Commitment): Hex | undefined =>
    c.status >= Status.Submitted
      ? (activity?.find((e) => e.name === "FixSubmitted" && Number(e.args.id) === c.id)?.args.prRef as Hex | undefined)
      : undefined;

  return (
    <div className="space-y-4">
      <WithdrawCard />
      <AwaitingApprovals commitments={awaiting} viewer={viewer} nameOf={nameOf} />
      <Card>
        <CardHeader>
          <CardTitle>Bounty board</CardTitle>
        </CardHeader>
        <CardContent>
          {bounties.length === 0 ? (
            <p className="text-sm text-muted">
              No bounty is open. Publish a critical release from the demo panel to open one.
            </p>
          ) : (
            <div className="divide-y divide-line/60">
              {bounties.map((c) => (
                <BountyCard key={c.id} c={c} prRef={prRefOf(c)} viewer={viewer} nameOf={nameOf} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
