import { CommitmentActions } from "@/components/CommitmentActions";
import { Sheet } from "@/components/ui/sheet";
import { StatusBadge } from "@/components/status";
import { Avatar } from "@/components/Avatar";
import { useDeployment } from "@/hooks/deployment";
import type { useViewer } from "@/hooks/viewer";
import { ACTION_LABEL, type Ecosystem, SEVERITY_LABEL, isLive, shortName } from "@/lib/domain";
import { formatEth, relativeTime, shortAddress } from "@/lib/format";
import { parseNodeId } from "@/lib/graph";

/** Side panel for the node clicked in the graph or table. */
export function DetailPanel({
  nodeId,
  ecosystem,
  viewer,
  onClose,
}: {
  nodeId: string | undefined;
  ecosystem: Ecosystem | undefined;
  viewer: ReturnType<typeof useViewer>;
  onClose: () => void;
}) {
  const { accounts } = useDeployment();
  const label = (address: string) => accounts.find((a) => a.address.toLowerCase() === address.toLowerCase())?.label;
  const target = nodeId ? parseNodeId(nodeId) : undefined;
  const nameOf = (id: string) => ecosystem?.projects.find((p) => p.id === id)?.name ?? id;

  const project = target?.type === "project" ? ecosystem?.projects.find((p) => p.id === target.id) : undefined;
  const commitment = target?.type === "commitment" ? ecosystem?.commitments[Number(target.id)] : undefined;

  return (
    <Sheet
      open={!!(project ?? commitment)}
      onOpenChange={(open) => !open && onClose()}
      title={project ? project.name : commitment ? `Commitment #${commitment.id}` : "Details"}
      description={project ? "Project in the dependency graph" : "A WHEN / IF / THEN commitment"}
    >
      {project && ecosystem && (
        <div className="space-y-4 text-sm">
          <div>
            <h3 className="mb-1 text-sm font-medium text-muted">Maintainers</h3>
            <ul className="space-y-1.5">
              {project.maintainers.map((m) => (
                <li key={m} className="flex items-center gap-2">
                  <Avatar seed={m} label={shortName(project.name)} size={24} />
                  {label(m) ?? "Maintainer"} <code className="text-xs text-muted">{shortAddress(m)}</code>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium text-muted">Depends on</h3>
            <p>{ecosystem.dependencies.filter((d) => d.downstream === project.id).map((d) => nameOf(d.upstream)).join(", ") || "Nothing: this is an upstream library."}</p>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium text-muted">Depended on by</h3>
            <p>{ecosystem.dependencies.filter((d) => d.upstream === project.id).map((d) => nameOf(d.downstream)).join(", ") || "Nobody yet."}</p>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium text-muted">Commitments</h3>
            <ul className="divide-y divide-line/60">
              {ecosystem.commitments
                .filter((c) => c.projectId === project.id)
                .map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      #{c.id} · {formatEth(c.escrow || c.amount)} ETH {ACTION_LABEL[c.action]}
                    </span>
                    <StatusBadge status={c.status} />
                  </li>
                ))}
            </ul>
          </div>
        </div>
      )}

      {commitment && ecosystem && (
        <div className="space-y-4 text-sm">
          <StatusBadge status={commitment.status} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">Owner</dt>
            <dd>{nameOf(commitment.projectId)}</dd>
            <dt className="text-muted">WHEN</dt>
            <dd>
              {commitment.parentId !== null
                ? `commitment #${commitment.parentId} pays out`
                : `${nameOf(commitment.source)} publishes a ${commitment.eventKind === 1 ? "security advisory" : `${SEVERITY_LABEL[commitment.minSeverity ?? 0]}+ release`}`}
            </dd>
            <dt className="text-muted">THEN</dt>
            <dd>
              {ACTION_LABEL[commitment.action]} of {formatEth(commitment.escrow || commitment.amount)} ETH
              {commitment.payee !== `0x${"00".repeat(32)}` && <> to {nameOf(commitment.payee)}</>}
            </dd>
            <dt className="text-muted">Escrow</dt>
            <dd>{formatEth(commitment.escrow)} ETH held in the vault</dd>
            <dt className="text-muted">Funder</dt>
            <dd>{label(commitment.funder) ?? shortAddress(commitment.funder)}</dd>
            <dt className="text-muted">Expires</dt>
            <dd>
              <time dateTime={new Date(commitment.expiry * 1000).toISOString()}>{relativeTime(commitment.expiry)}</time>
            </dd>
          </dl>
          {isLive(commitment.status) && <CommitmentActions commitment={commitment} viewer={viewer} />}
        </div>
      )}
    </Sheet>
  );
}
