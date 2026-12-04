import { Background, Controls, ReactFlow, ReactFlowProvider, type Edge, type Node } from "@xyflow/react";
import { useMemo } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { buildGraph, type GraphSelection, type Pulse } from "@/lib/graph";
import type { Ecosystem } from "@/lib/domain";
import { CommitmentNode, ProjectNode } from "./nodes";
import { PulseEdge } from "./PulseEdge";

const nodeTypes = { project: ProjectNode, commitment: CommitmentNode };
const edgeTypes = { pulse: PulseEdge };

export function EcosystemGraph({
  ecosystem,
  selection,
  pulses,
  onSelect,
}: {
  ecosystem: Ecosystem | undefined;
  selection: GraphSelection;
  pulses: readonly Pulse[];
  onSelect: (nodeId: string) => void;
}) {
  const { nodes, edges } = useMemo(() => {
    if (!ecosystem) return { nodes: [] as Node[], edges: [] as Edge[] };
    const graph = buildGraph(ecosystem, selection, pulses);
    // Give every node its click handler without putting functions in the pure layout code.
    graph.nodes = graph.nodes.map((n) => ({ ...n, data: { ...n.data, onSelect: () => onSelect(n.id) } }));
    return graph;
  }, [ecosystem, selection, pulses, onSelect]);

  if (!ecosystem) return <Skeleton className="h-[560px] w-full" />;

  return (
    <div className="h-[560px] w-full overflow-hidden rounded-lg border border-line" role="group" aria-label="Ecosystem graph. A table version follows below.">
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          fitViewOptions={{ padding: 0.15 }}
          minZoom={0.3}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
        >
          <Background gap={28} color="var(--color-line)" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}
