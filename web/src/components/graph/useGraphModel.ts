import { applyNodeChanges, type Edge, type Node, type NodeChange } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { PlayerState } from "@/hooks/cascadePlayer";
import { decorateGraph, decorateSignal, signalRipple, type SignalRipple } from "@/lib/cascadeGraph";
import type { Ecosystem } from "@/lib/domain";
import { buildGraph, type GraphSelection, type Pulse } from "@/lib/graph";

/** How long the canvas stays tilted after the cascade's last step. */
const TILT_TAIL_MS = 700;

interface GraphModelInput {
  ecosystem: Ecosystem | undefined;
  selection: GraphSelection;
  pulses: readonly Pulse[];
  onSelect: (nodeId: string) => void;
  playback: PlayerState | null;
}

/**
 * The nodes and edges to draw: the layout, decorated with the playing cascade or, when none plays,
 * the signal ripple from the last clicked node. Each node carries its click handler.
 */
export function useGraphModel({ ecosystem, selection, pulses, onSelect, playback }: GraphModelInput) {
  const [ripple, setRipple] = useState<SignalRipple | null>(null);
  return useMemo(() => {
    if (!ecosystem) return { nodes: [] as Node[], edges: [] as Edge[] };
    const base = buildGraph(ecosystem, selection, playback ? [] : pulses);
    const graph = playback ? decorateGraph(base, playback, ecosystem) : decorateSignal(base, ripple);
    // Give every node its click handler without putting functions in the pure layout code.
    const select = (id: string) => {
      onSelect(id);
      if (!playback) setRipple(signalRipple(base.edges, id, Date.now()));
    };
    graph.nodes = graph.nodes.map((n) => ({ ...n, data: { ...n.data, onSelect: () => select(n.id) } }));
    return graph;
  }, [ecosystem, selection, pulses, onSelect, playback, ripple]);
}

/** 2.5D: true while a cascade plays (the canvas tilts back), then false again. */
export function useTilt(playback: PlayerState | null, reduced: boolean): boolean {
  const [tilted, setTilted] = useState(false);
  useEffect(() => {
    if (!playback || reduced) return setTilted(false);
    setTilted(true);
    const id = setTimeout(() => setTilted(false), playback.schedule.durationMs + TILT_TAIL_MS);
    return () => clearTimeout(id);
  }, [playback, reduced]);
  return tilted;
}

/**
 * Controlled nodes, the way React Flow expects: it reports sizes and handle positions through
 * onNodesChange, and every rebuild (a selection, a pulse) keeps the size it already measured.
 * Without this, rebuilt nodes lose their measurements and React Flow hides them and their edges.
 */
export function useSizedNodes(nodes: Node[]) {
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
  return { sizedNodes, onNodesChange };
}

/** The explainer bubble follows the selection; closing it hides it until another node is clicked. */
export function useExplainerBubble(node: string | undefined) {
  const [dismissed, setDismissed] = useState<string | undefined>();
  useEffect(() => setDismissed(undefined), [node]);
  return { open: node !== undefined && dismissed !== node, close: () => setDismissed(node) };
}
