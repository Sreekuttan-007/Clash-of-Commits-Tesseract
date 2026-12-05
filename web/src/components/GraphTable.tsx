import { ACTION_LABEL, type Ecosystem, shortName } from "@/lib/domain";
import { formatEth } from "@/lib/format";
import { STATUS_META } from "@/components/statusMeta";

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
  const nameOf = (id: string) => ecosystem.projects.find((p) => p.id === id)?.name ?? id;

  return (
    <details className="rounded-lg border border-line p-3" open>
      <summary className="cursor-pointer text-sm font-medium">Table view of the graph</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">Projects, their dependencies and their commitments</caption>
          <thead className="text-left text-xs font-medium text-muted">
            <tr>
              <th scope="col" className="p-2">
                Node
              </th>
              <th scope="col" className="p-2">
                Relationship
              </th>
              <th scope="col" className="p-2">
                Status
              </th>
              <th scope="col" className="p-2 text-right">
                Escrow
              </th>
            </tr>
          </thead>
          <tbody>
            {ecosystem.projects.map((p) => {
              const upstream = ecosystem.dependencies
                .filter((d) => d.downstream === p.id)
                .map((d) => shortName(nameOf(d.upstream)));
              const owned = ecosystem.commitments.filter((c) => c.projectId === p.id);
              return (
                <tr key={p.id} className="border-t border-line">
                  <th scope="row" className="p-2 font-medium">
                    <button
                      type="button"
                      className="rounded text-left text-cyan underline underline-offset-2"
                      onClick={() => onSelect(`p:${p.id}`)}
                    >
                      {p.name}
                    </button>
                  </th>
                  <td className="p-2 text-muted">
                    {upstream.length ? `depends on ${upstream.join(", ")}` : "upstream library"}
                  </td>
                  <td className="p-2 text-muted">{owned.length} commitments</td>
                  <td className="p-2 text-right">
                    {formatEth(owned.filter((c) => c.status < 5).reduce((s, c) => s + c.escrow, 0n))} ETH
                  </td>
                </tr>
              );
            })}
            {ecosystem.commitments.map((c) => (
              <tr key={c.id} className="border-t border-line/60">
                <th scope="row" className="p-2 pl-6 font-normal">
                  <button
                    type="button"
                    className="rounded text-left text-cyan underline underline-offset-2"
                    onClick={() => onSelect(`c:${c.id}`)}
                  >
                    Commitment #{c.id}
                  </button>
                </th>
                <td className="p-2 text-muted">
                  {shortName(nameOf(c.projectId))}:{" "}
                  {c.parentId !== null
                    ? `after #${c.parentId}`
                    : `on ${shortName(nameOf(c.source))} ${c.eventKind === 1 ? "advisory" : "release"}`}
                  , {ACTION_LABEL[c.action]}
                </td>
                <td className="p-2">{STATUS_META[c.status].label}</td>
                <td className="p-2 text-right">{formatEth(c.escrow || c.amount)} ETH</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
