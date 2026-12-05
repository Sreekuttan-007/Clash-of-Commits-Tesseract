import { STATUS_META } from "@/components/statusMeta";
import {
  ACTION_LABEL,
  type Commitment,
  type Ecosystem,
  EventKind,
  type Project,
  Status,
  shortName,
} from "@/lib/domain";
import { formatEth } from "@/lib/format";

type NameOf = (projectId: string) => string;

/** A row header that opens the node's side panel. */
function NodeButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="rounded text-left text-cyan underline underline-offset-2" onClick={onClick}>
      {label}
    </button>
  );
}

/** Escrow still held for a project: commitments that have not yet executed, refunded or drained. */
const heldEscrow = (owned: readonly Commitment[]) =>
  owned.filter((c) => c.status < Status.Executed).reduce((sum, c) => sum + c.escrow, 0n);

function ProjectRow({
  p,
  ecosystem,
  nameOf,
  onSelect,
}: {
  p: Project;
  ecosystem: Ecosystem;
  nameOf: NameOf;
  onSelect: (nodeId: string) => void;
}) {
  const upstream = ecosystem.dependencies
    .filter((d) => d.downstream === p.id)
    .map((d) => shortName(nameOf(d.upstream)));
  const owned = ecosystem.commitments.filter((c) => c.projectId === p.id);
  return (
    <tr className="border-t border-line">
      <th scope="row" className="p-2 font-medium">
        <NodeButton label={p.name} onClick={() => onSelect(`p:${p.id}`)} />
      </th>
      <td className="p-2 text-muted">{upstream.length ? `depends on ${upstream.join(", ")}` : "upstream library"}</td>
      <td className="p-2 text-muted">{owned.length} commitments</td>
      <td className="p-2 text-right">{formatEth(heldEscrow(owned))} ETH</td>
    </tr>
  );
}

/** "project-b: on lib-a release, migration bounty" or "project-c: after #0, grant". */
function relationship(c: Commitment, nameOf: NameOf): string {
  const when =
    c.parentId !== null
      ? `after #${c.parentId}`
      : `on ${shortName(nameOf(c.source))} ${c.eventKind === EventKind.Advisory ? "advisory" : "release"}`;
  return `${shortName(nameOf(c.projectId))}: ${when}, ${ACTION_LABEL[c.action]}`;
}

function CommitmentRow({ c, nameOf, onSelect }: { c: Commitment; nameOf: NameOf; onSelect: (nodeId: string) => void }) {
  return (
    <tr className="border-t border-line/60">
      <th scope="row" className="p-2 pl-6 font-normal">
        <NodeButton label={`Commitment #${c.id}`} onClick={() => onSelect(`c:${c.id}`)} />
      </th>
      <td className="p-2 text-muted">{relationship(c, nameOf)}</td>
      <td className="p-2">{STATUS_META[c.status].label}</td>
      <td className="p-2 text-right">{formatEth(c.escrow || c.amount)} ETH</td>
    </tr>
  );
}

const COLUMNS = ["Node", "Relationship", "Status", "Escrow"] as const;

/**
 * The graph as a table, kept in sync because it reads the same data. Screen reader and
 * keyboard users get the same information and the same ability to open a node.
 */
export function GraphTable({
  ecosystem,
  onSelect,
}: {
  ecosystem: Ecosystem | undefined;
  onSelect: (nodeId: string) => void;
}) {
  if (!ecosystem) return null;
  const nameOf: NameOf = (id) => ecosystem.projects.find((p) => p.id === id)?.name ?? id;
  return (
    <details className="rounded-lg border border-line p-3" open>
      <summary className="cursor-pointer text-sm font-medium">Table view of the graph</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">Projects, their dependencies and their commitments</caption>
          <thead className="text-left text-xs font-medium text-muted">
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className={column === "Escrow" ? "p-2 text-right" : "p-2"}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ecosystem.projects.map((p) => (
              <ProjectRow key={p.id} p={p} ecosystem={ecosystem} nameOf={nameOf} onSelect={onSelect} />
            ))}
            {ecosystem.commitments.map((c) => (
              <CommitmentRow key={c.id} c={c} nameOf={nameOf} onSelect={onSelect} />
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
