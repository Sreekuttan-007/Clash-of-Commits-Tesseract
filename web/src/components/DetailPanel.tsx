import { CommitmentActions } from "@/components/CommitmentActions";
import { Sheet } from "@/components/ui/sheet";
import { StatusBadge } from "@/components/status";
import { Avatar } from "@/components/Avatar";
import { useDeployment } from "@/hooks/deployment";
import type { useViewer } from "@/hooks/viewer";
import {
  ACTION_LABEL,
  type Commitment,
  type Ecosystem,
  EventKind,
  type Project,
  SEVERITY_LABEL,
  Severity,
  ZERO_BYTES32,
  isLive,
  shortName,
} from "@/lib/domain";
import { formatEth, relativeTime, shortAddress } from "@/lib/format";
import { parseNodeId } from "@/lib/graph";

type NameOf = (id: string) => string;
type LabelOf = (address: string) => string | undefined;

/** Joins project names, or says `empty` when there are none. */
const listOrElse = (names: string[], empty: string) => (names.length > 0 ? names.join(", ") : empty);

/** What fires the commitment, in words: another commitment's payout or an upstream event. */
function whenText(c: Commitment, nameOf: NameOf): string {
  if (c.parentId !== null) return `commitment #${c.parentId} pays out`;
  const event =
    c.eventKind === EventKind.Advisory
      ? "security advisory"
      : `${SEVERITY_LABEL[c.minSeverity ?? Severity.Patch]}+ release`;
  return `${nameOf(c.source)} publishes a ${event}`;
}

function ProjectDetails({
  project,
  ecosystem,
  nameOf,
  labelOf,
}: {
  project: Project;
  ecosystem: Ecosystem;
  nameOf: NameOf;
  labelOf: LabelOf;
}) {
  const upstreams = ecosystem.dependencies.filter((d) => d.downstream === project.id).map((d) => nameOf(d.upstream));
  const dependents = ecosystem.dependencies.filter((d) => d.upstream === project.id).map((d) => nameOf(d.downstream));
  return (
    <div className="space-y-4 text-sm">
      <div>
        <h3 className="mb-1 text-sm font-medium text-muted">Maintainers</h3>
        <ul className="space-y-1.5">
          {project.maintainers.map((m) => (
            <li key={m} className="flex items-center gap-2">
              <Avatar seed={m} label={shortName(project.name)} size={24} />
              {labelOf(m) ?? "Maintainer"} <code className="text-xs text-muted">{shortAddress(m)}</code>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-1 text-sm font-medium text-muted">Depends on</h3>
        <p>{listOrElse(upstreams, "Nothing: this is an upstream library.")}</p>
      </div>
      <div>
        <h3 className="mb-1 text-sm font-medium text-muted">Depended on by</h3>
        <p>{listOrElse(dependents, "Nobody yet.")}</p>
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
  );
}

function CommitmentDetails({
  commitment,
  viewer,
  nameOf,
  labelOf,
}: {
  commitment: Commitment;
  viewer: ReturnType<typeof useViewer>;
  nameOf: NameOf;
  labelOf: LabelOf;
}) {
  return (
    <div className="space-y-4 text-sm">
      <StatusBadge status={commitment.status} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-muted">Owner</dt>
        <dd>{nameOf(commitment.projectId)}</dd>
        <dt className="text-muted">WHEN</dt>
        <dd>{whenText(commitment, nameOf)}</dd>
        <dt className="text-muted">THEN</dt>
        <dd>
          {ACTION_LABEL[commitment.action]} of {formatEth(commitment.escrow || commitment.amount)} ETH
          {commitment.payee !== ZERO_BYTES32 && <> to {nameOf(commitment.payee)}</>}
        </dd>
        <dt className="text-muted">Escrow</dt>
        <dd>{formatEth(commitment.escrow)} ETH held in the vault</dd>
        <dt className="text-muted">Funder</dt>
        <dd>{labelOf(commitment.funder) ?? shortAddress(commitment.funder)}</dd>
        <dt className="text-muted">Expires</dt>
        <dd>
          <time dateTime={new Date(commitment.expiry * 1000).toISOString()}>{relativeTime(commitment.expiry)}</time>
        </dd>
      </dl>
      {isLive(commitment.status) && <CommitmentActions commitment={commitment} viewer={viewer} />}
    </div>
  );
}

/** The project or commitment a node id points at, if it still exists. */
function resolveNode(
  nodeId: string | undefined,
  ecosystem: Ecosystem | undefined,
): { project?: Project; commitment?: Commitment } {
  if (!nodeId || !ecosystem) return {};
  const target = parseNodeId(nodeId);
  if (target.type === "project") return { project: ecosystem.projects.find((p) => p.id === target.id) };
  return { commitment: ecosystem.commitments[Number(target.id)] };
}

const panelTitle = (project?: Project, commitment?: Commitment) =>
  project ? project.name : commitment ? `Commitment #${commitment.id}` : "Details";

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
  const labelOf: LabelOf = (address) => accounts.find((a) => a.address.toLowerCase() === address.toLowerCase())?.label;
  const nameOf: NameOf = (id) => ecosystem?.projects.find((p) => p.id === id)?.name ?? id;
  const { project, commitment } = resolveNode(nodeId, ecosystem);

  return (
    <Sheet
      open={!!(project ?? commitment)}
      onOpenChange={(open) => !open && onClose()}
      title={panelTitle(project, commitment)}
      description={project ? "Project in the dependency graph" : "A WHEN / IF / THEN commitment"}
    >
      {project && ecosystem && (
        <ProjectDetails project={project} ecosystem={ecosystem} nameOf={nameOf} labelOf={labelOf} />
      )}
      {commitment && ecosystem && (
        <CommitmentDetails commitment={commitment} viewer={viewer} nameOf={nameOf} labelOf={labelOf} />
      )}
    </Sheet>
  );
}
