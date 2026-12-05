import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { Skeleton } from "@/components/ui/skeleton";
import type { PlayerState } from "@/hooks/cascadePlayer";
import type { Ecosystem } from "@/lib/domain";
import type { GraphSelection, Pulse } from "@/lib/graph";
import { usePrefersReducedMotion } from "@/lib/motion";
import { CameraFollow } from "./CameraFollow";
import { CascadeOverlay } from "./CascadeOverlay";
import { GraphHeader } from "./GraphHeader";
import { NodeExplainer } from "./NodeExplainer";
import { CommitmentNode, ProjectNode } from "./nodes";
import { PulseEdge } from "./PulseEdge";
import { useExplainerBubble, useGraphModel, useSizedNodes, useTilt } from "./useGraphModel";

const nodeTypes = { project: ProjectNode, commitment: CommitmentNode };
const edgeTypes = { pulse: PulseEdge };
const FIT_PADDING = 0.08;
const MIN_ZOOM = 0.3;

/** The React Flow canvas itself: static layout (no dragging or connecting), plus the presenter camera. */
function FlowCanvas({
  nodes,
  edges,
  onNodesChange,
  follow,
}: {
  nodes: Node[];
  edges: Edge[];
  onNodesChange: (changes: NodeChange[]) => void;
  /** The cascade the camera follows, or null to leave the camera alone. */
  follow: PlayerState | null;
}) {
  return (
    <ReactFlowProvider>
      <ReactFlow
        nodes={nodes}
        onNodesChange={onNodesChange}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: FIT_PADDING }}
        minZoom={MIN_ZOOM}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
      >
        <Background gap={24} size={1.2} color="var(--color-line)" />
        <Controls showInteractive={false} position="bottom-right" />
        {follow && <CameraFollow playback={follow} />}
      </ReactFlow>
    </ReactFlowProvider>
  );
}

interface EcosystemGraphProps {
  ecosystem: Ecosystem | undefined;
  selection: GraphSelection;
  pulses: readonly Pulse[];
  onSelect: (nodeId: string) => void;
  /** The cascade that is playing, if any. */
  playback?: PlayerState | null;
  onReplay?: () => void;
  onDismissCascade?: () => void;
}

/** The dependency graph: projects, commitments and the cascades that run between them. */
export function EcosystemGraph({ playback = null, ...props }: EcosystemGraphProps) {
  const { ecosystem, selection, onReplay, onDismissCascade } = props;
  const reduced = usePrefersReducedMotion();
  // A click sends a dependency signal out from the node; a playing cascade takes precedence.
  const { nodes, edges } = useGraphModel({ ...props, playback });
  const tilted = useTilt(playback, reduced);
  const { sizedNodes, onNodesChange } = useSizedNodes(nodes);
  const bubble = useExplainerBubble(selection.node);

  if (!ecosystem) return <Skeleton className="h-[640px] w-full rounded-2xl" />;

  return (
    <section className="panel overflow-hidden" aria-labelledby="graph-title">
      <GraphHeader />
      <div
        className="graph-canvas relative h-[600px] w-full"
        role="group"
        aria-label="Ecosystem graph. A table version follows below."
      >
        <div
          className="h-full w-full transition-transform duration-700 ease-out [transform-origin:50%_35%]"
          style={{ transform: tilted ? "perspective(1400px) rotateX(18deg) scale(0.93)" : "none" }}
        >
          <FlowCanvas
            nodes={sizedNodes}
            edges={edges}
            onNodesChange={onNodesChange}
            follow={reduced ? null : playback}
          />
        </div>
        {playback && (
          <CascadeOverlay
            playback={playback}
            ecosystem={ecosystem}
            onReplay={() => onReplay?.()}
            onDismiss={() => onDismissCascade?.()}
          />
        )}
        {bubble.open && selection.node && (
          <NodeExplainer ecosystem={ecosystem} nodeId={selection.node} onClose={bubble.close} />
        )}
      </div>
    </section>
  );
}
