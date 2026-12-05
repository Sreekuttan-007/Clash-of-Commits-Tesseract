import { Coins, ExternalLink } from "lucide-react";
import { useAccount, useReadContract } from "wagmi";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/status";
import { CommitmentActions } from "@/components/CommitmentActions";
import { useContracts } from "@/hooks/deployment";
import type { ActivityEntry } from "@/hooks/activity";
import { useTx } from "@/hooks/tx";
import type { useViewer } from "@/hooks/viewer";
import { ACTION_LABEL, ActionKind, type Ecosystem, Status, shortName } from "@/lib/domain";
import { formatEth, shortAddress, shortHash } from "@/lib/format";
import { isHttpUrl, prUrlFor } from "@/lib/pr";
import type { Hex } from "viem";

/** Triggered bounties: contributors submit PRs, maintainers approve or reject, recipients withdraw. */
export function BountyBoard({
  ecosystem,
  activity,
  viewer,
}: {
  ecosystem: Ecosystem | undefined;
  activity: ActivityEntry[] | undefined;
  viewer: ReturnType<typeof useViewer>;
}) {
  const { vault } = useContracts();
  const { address } = useAccount();
  const tx = useTx();
  const { data: pending } = useReadContract({
    ...vault,
    functionName: "pendingOf",
    args: [address!],
    query: { enabled: !!address, refetchInterval: 3_000 },
  });

  const bounties = (ecosystem?.commitments ?? []).filter(
    (c) =>
      (c.action === ActionKind.Bounty || c.action === ActionKind.PatchBounty) &&
      c.status >= Status.Triggered &&
      c.status !== Status.Paused,
  );
  const awaiting = (ecosystem?.commitments ?? []).filter(
    (c) => c.status === Status.PendingApproval && viewer.canApproveSubscription(c),
  );
  const name = (id: string) => shortName(ecosystem?.projects.find((p) => p.id === id)?.name ?? "?");
  const prRefOf = (id: number): Hex | undefined =>
    activity?.find((e) => e.name === "FixSubmitted" && Number(e.args.id) === id)?.args.prRef as Hex | undefined;
  const owed = pending ?? 0n;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <div>
            <p className="text-sm text-muted">Withdrawable balance</p>
            <p className="text-xl font-semibold tabular-nums">{formatEth(owed)} ETH</p>
          </div>
          <Button
            variant="primary"
            disabled={owed === 0n}
            onClick={() =>
              void tx
                .run("Withdraw", { ...vault, functionName: "withdraw" })
                .catch(() => undefined /* the toast already shows the error */)
            }
          >
            <Coins className="h-4 w-4" aria-hidden /> Withdraw
          </Button>
        </CardContent>
      </Card>

      {awaiting.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Subscriptions awaiting your approval</CardTitle>
            <CardDescription>
              Only you can let these subscribe to what you maintain, so strangers cannot fill the slots.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-line/60">
              {awaiting.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <span>
                    <strong className="font-semibold">#{c.id}</strong> from {name(c.projectId)}:{" "}
                    {formatEth(c.escrow || c.amount)} ETH {ACTION_LABEL[c.action]}
                  </span>
                  <CommitmentActions commitment={c} viewer={viewer} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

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
              {bounties.map((c) => {
                const ref = c.status >= Status.Submitted ? prRefOf(c.id) : undefined;
                const url = ref ? prUrlFor(ref) : undefined;
                return (
                  <article key={c.id} className="space-y-2 py-4 first:pt-0 last:pb-0" aria-label={`Bounty ${c.id}`}>
                    <header className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold">
                        #{c.id} · {name(c.action === ActionKind.PatchBounty ? c.source : c.projectId)}{" "}
                        {ACTION_LABEL[c.action]}
                      </h3>
                      <StatusBadge status={c.status} />
                    </header>
                    <p className="text-sm text-muted">
                      <span className="font-medium tabular-nums text-fg">{formatEth(c.escrow || c.amount)} ETH</span>{" "}
                      escrowed by {name(c.projectId)}
                      {c.status >= Status.Submitted &&
                        c.beneficiary !== "0x0000000000000000000000000000000000000000" && (
                          <> · claimant {shortAddress(c.beneficiary)}</>
                        )}
                    </p>
                    {ref && (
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
                            {shortHash(ref)}
                          </code>
                        )}
                      </p>
                    )}
                    <CommitmentActions commitment={c} viewer={viewer} />
                  </article>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
