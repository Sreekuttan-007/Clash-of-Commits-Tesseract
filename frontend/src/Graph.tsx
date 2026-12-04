import { Background, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { formatEther } from "viem";
import { STATUS, type Commitment, type Project } from "./useEcosystem";

/** Projects on top, commitments below; animated edges show live consequences. */
export function Graph({ projects, commitments }: { projects: Project[]; commitments: Commitment[] }) {
  const nodes: Node[] = [
    ...projects.map((p, i) => ({
      id: p.id,
      position: { x: i === 0 ? 250 : (i - 1) * 500, y: i === 0 ? 0 : 120 },
      data: { label: p.name },
      className: "project",
    })),
    ...commitments.map((c) => ({
      id: `c${c.id}`,
      position: { x: (c.id % 2) * 500 + (c.id > 1 ? 120 : 0), y: 260 + Math.floor(c.id / 2) * 120 },
      data: { label: `#${c.id} ${c.action === 0 ? "Bounty" : "Grant"} ${formatEther(c.amount)} ETH: ${STATUS[c.status]}` },
      className: `status-${STATUS[c.status]}`,
    })),
  ];
  const edges: Edge[] = [
    ...projects.flatMap((p) => p.upstreams.map((u) => ({ id: `${u}-${p.id}`, source: u, target: p.id }))),
    ...commitments.map((c) => ({
      id: `e${c.id}`,
      source: c.trigger === 0 ? c.projectId : `c${BigInt(c.source)}`,
      target: `c${c.id}`,
      animated: c.status !== 0,
      label: c.trigger === 0 ? "on release" : "on payout",
    })),
  ];
  return (
    <div className="graph" aria-label="Dependency and commitment graph. The same data is listed in the table below.">
      <ReactFlow nodes={nodes} edges={edges} fitView>
        <Background />
      </ReactFlow>
    </div>
  );
}
