import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  useReactFlow,
  type Edge,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MousePointerClick } from "lucide-react";
import type { PlayerState } from "@/hooks/cascadePlayer";
import { decorateGraph, decorateSignal, signalRipple, type SignalRipple } from "@/lib/cascadeGraph";
import { Skeleton } from "@/components/ui/skeleton";
import { buildGraph, type GraphSelection, type Pulse } from "@/lib/graph";
import type { Ecosystem } from "@/lib/domain";
import { CascadeOverlay } from "./CascadeOverlay";
import { NodeExplainer } from "./NodeExplainer";
import { CommitmentNode, ProjectNode } from "./nodes";
import { PulseEdge } from "./PulseEdge";
import { usePrefersReducedMotion } from "@/lib/motion";

const nodeTypes = { project: ProjectNode, commitment: CommitmentNode };
const edgeTypes = { pulse: PulseEdge };

export function EcosystemGraph({
  ecosystem,
  selection,
  pulses,
  onSelect,
  playback = null,
  onReplay,
  onDismissCascade,
}: {
  ecosystem: Ecosystem | undefined;
  selection: GraphSelection;
  pulses: readonly Pulse[];
  onSelect: (nodeId: string) => void;
  /** The cascade that is playing, if any. */
  playback?: PlayerState | null;
  onReplay?: () => void;
  onDismissCascade?: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  // A click sends a dependency signal out from the node; a playing cascade takes precedence.
  const [ripple, setRipple] = useState<SignalRipple | null>(null);
  const { nodes, edges } = useMemo(() => {
    if (!ecosystem) return { nodes: [] as Node[], edges: [] as Edge[] };
    const base = buildGraph(ecosystem, selection, playback ? [] : pulses);
    const graph = playback ? decorateGraph(base, playback, ecosystem) : decorateSignal(base, ripple);
    // Give every node its click handler without putting functions in the pure layout code.
    graph.nodes = graph.nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        onSelect: () => {
          onSelect(n.id);
          if (!playback) setRipple(signalRipple(base.edges, n.id, Date.now()));
        },
      },
    }));
    return graph;
  }, [ecosystem, selection, pulses, onSelect, playback, ripple]);

  // 2.5D: the canvas tilts back while the cascade plays, then lies flat again.
  const [tilted, setTilted] = useState(false);
  useEffect(() => {
    if (!playback || reduced) return setTilted(false);
    setTilted(true);
    const id = setTimeout(() => setTilted(false), playback.schedule.durationMs + 700);
    return () => clearTimeout(id);
  }, [playback, reduced]);

  // Controlled nodes, the way React Flow expects: it reports sizes and handle positions through
  // onNodesChange, and every rebuild (a selection, a pulse) keeps the size it already measured.
  // Without this, rebuilt nodes lose their measurements and React Flow hides them and their edges.
  const [sizedNodes, setSizedNodes] = useState<Node[]>([]);
  useEffect(() => {
    setSizedNodes((previous) => {
      const measured = new Map(previous.map((n) => [n.id, n.measured]));
      return nodes.map((n) => ({ ...n, measured: measured.get(n.id) }));
    });
  }, [nodes]);
  const onNodesChange = useCallback(
    (changes: NodeChange[]) => setSizedNodes((current) => applyNodeChanges(changes, current)),
    [],
  );

  // The bubble follows the selection; closing it hides it until another node is clicked.
  const [dismissed, setDismissed] = useState<string | undefined>();
  useEffect(() => setDismissed(undefined), [selection.node]);

  if (!ecosystem) return <Skeleton className="h-[640px] w-full rounded-2xl" />;

  return (
    <section className="panel overflow-hidden" aria-labelledby="graph-title">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line px-5 py-3.5">
        <div>
          <h2 id="graph-title" className="text-base font-semibold">
            Dependency graph
          </h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
            <MousePointerClick className="h-3.5 w-3.5" aria-hidden />
            Click a project or commitment for a quick explanation
          </p>
        </div>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
          <li className="flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden>
              <line x1="0" y1="3" x2="22" y2="3" stroke="var(--color-edge)" strokeWidth="1.5" strokeDasharray="2 4" />
            </svg>
            Depends on
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden>
              <line x1="0" y1="3" x2="22" y2="3" stroke="var(--color-amber)" strokeWidth="2" />
            </svg>
            Upstream trigger
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden>
              <line x1="0" y1="3" x2="22" y2="3" stroke="var(--color-cyan)" strokeWidth="2" />
            </svg>
            Cascade
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm ring-2 ring-amber/70" aria-hidden />
            In blast radius
          </li>
        </ul>
      </header>
      <div
        className="graph-canvas relative h-[600px] w-full"
        role="group"
        aria-label="Ecosystem graph. A table version follows below."
      >
        <div
          className="h-full w-full transition-transform duration-700 ease-out [transform-origin:50%_35%]"
          style={{ transform: tilted ? "perspective(1400px) rotateX(18deg) scale(0.93)" : "none" }}
        >
          <ReactFlowProvider>
            <ReactFlow
              nodes={sizedNodes}
              onNodesChange={onNodesChange}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              fitView
              fitViewOptions={{ padding: 0.08 }}
              minZoom={0.3}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
            >
              <Background gap={24} size={1.2} color="var(--color-line)" />
              <Controls showInteractive={false} position="bottom-right" />
              {playback && !reduced && <CameraFollow playback={playback} />}
            </ReactFlow>
          </ReactFlowProvider>
        </div>
        {playback && (
          <CascadeOverlay
            playback={playback}
            ecosystem={ecosystem}
            onReplay={() => onReplay?.()}
            onDismiss={() => onDismissCascade?.()}
          />
        )}
        {selection.node && dismissed !== selection.node && (
          <NodeExplainer ecosystem={ecosystem} nodeId={selection.node} onClose={() => setDismissed(selection.node)} />
        )}
      </div>
    </section>
  );
}

/** Presenter camera: eases toward each level of the cascade as it fires, then frames the whole graph. */
function CameraFollow({ playback }: { playback: PlayerState }) {
  const flow = useReactFlow();
  useEffect(() => {
    const { cascade, schedule } = playback;
    const levels = new Map<number, Set<string>>();
    cascade.steps.forEach((s, i) => {
      const at = schedule.startMs[i]!;
      levels.set(at, (levels.get(at) ?? new Set()).add(`c:${s.commitmentId}`));
    });
    const timers = [...levels].map(([at, ids]) =>
      setTimeout(() => {
        const boxes = [...ids].map((id) => flow.getInternalNode(id)).filter((n) => n !== undefined);
        if (boxes.length === 0) return;
        const cx =
          boxes.reduce((sum, n) => sum + n.internals.positionAbsolute.x + (n.measured.width ?? 0) / 2, 0) /
          boxes.length;
        const cy =
          boxes.reduce((sum, n) => sum + n.internals.positionAbsolute.y + (n.measured.height ?? 0) / 2, 0) /
          boxes.length;
        // Pan only: the zoom stays where it is, so nothing important leaves the frame.
        void flow.setCenter(cx, cy, { zoom: flow.getZoom(), duration: 600 });
      }, at + 200),
    );
    timers.push(setTimeout(() => void flow.fitView({ padding: 0.08, duration: 800 }), schedule.durationMs + 500));
    return () => timers.forEach(clearTimeout);
  }, [playback, flow]);
  return null;
}
