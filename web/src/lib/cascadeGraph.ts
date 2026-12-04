import type { Edge, Node } from "@xyflow/react";
import type { PlayerState } from "@/hooks/cascadePlayer";
import type { CascadeKind } from "./cascade";
import type { Ecosystem } from "./domain";
import type { NodeCascade } from "./graph";

export const CASCADE_STROKE: Record<CascadeKind, string> = {
  opened: "var(--color-amber)",
  paid: "var(--color-ok)",
  paused: "#e8806d",
  drained: "#e8806d",
  resumed: "var(--color-cyan)",
  skipped: "var(--color-muted)",
};

/** More ETH, more and thicker particles: 2 to 8 particles, 2 to 5 px, on a log scale. */
export function particleSize(amountWei: bigint): { count: number; width: number } {
  const eth = Number(amountWei) / 1e18;
  const scale = Math.log10(eth * 100 + 1) / Math.log10(1_001); // 0 at 0 ETH, 1 at 10 ETH
  return { count: Math.round(2 + 6 * Math.min(1, scale)), width: Math.round((2 + 3 * Math.min(1, scale)) * 10) / 10 };
}

/** Per commitment: when the burst reaches it and how it ends up. */
export function nodeEffects(playback: PlayerState, eco: Ecosystem): Map<number, NodeCascade> {
  const { cascade, schedule, key } = playback;
  const effects = new Map<number, NodeCascade>();
  cascade.steps.forEach((step, i) => {
    const existing = effects.get(step.commitmentId);
    const c = eco.commitments.find((x) => x.id === step.commitmentId);
    const full = c?.amount && c.amount > 0n ? c.amount : step.amountWei || 1n;
    const moved = step.kind === "paid" || step.kind === "paused" ? step.amountWei : 0n;
    const leftPct = step.kind === "drained" ? 0 : Math.max(0, Math.min(100, Number(((full - moved) * 100n) / full)));
    effects.set(step.commitmentId, {
      key,
      delayMs: existing?.delayMs ?? schedule.startMs[i]!, // the first step is when the burst arrives
      kind: step.kind,
      amountWei: step.amountWei,
      leftPct: step.kind === "opened" || step.kind === "skipped" || step.kind === "resumed" ? 100 : leftPct,
    });
  });
  return effects;
}

/** Adds a click's dependency signal: blue rings on the nodes it reaches, blue particles on its path. */
export function decorateSignal(graph: { nodes: Node[]; edges: Edge[] }, ripple: SignalRipple | null): { nodes: Node[]; edges: Edge[] } {
  if (!ripple) return graph;
  const nodes = graph.nodes.map((n) => {
    const hops = ripple.hops.get(n.id);
    if (hops === undefined) return n;
    const delayMs = hops === 0 ? 0 : (hops - 1) * SIGNAL_HOP_MS + SIGNAL_TRAVEL_MS;
    return { ...n, data: { ...n.data, signal: { key: ripple.key, origin: hops === 0, delayMs } } };
  });
  const edges = graph.edges.map((e) => {
    const hit = ripple.edges.get(e.id);
    if (!hit) return e;
    const particles = { key: ripple.key, delayMs: hit.delayMs, count: 3, width: 2.5, color: SIGNAL_COLOR, travelS: SIGNAL_TRAVEL_MS / 1000, reverse: hit.reverse, fadeOut: true };
    return { ...e, data: { ...e.data, particles } };
  });
  return { nodes, edges };
}

/** Adds the playing cascade to a built graph: node effects, edge particles and the shockwave source. */
export function decorateGraph(graph: { nodes: Node[]; edges: Edge[] }, playback: PlayerState | null, eco: Ecosystem): { nodes: Node[]; edges: Edge[] } {
  if (!playback) return graph;
  const effects = nodeEffects(playback, eco);
  const nodes = graph.nodes.map((n) => {
    if (n.type === "project") {
      const isSource = n.id === `p:${playback.cascade.sourceProjectId}`;
      return isSource ? { ...n, data: { ...n.data, cascade: { key: playback.key, source: true } } } : n;
    }
    const effect = effects.get(Number(n.id.slice(2)));
    return effect ? { ...n, data: { ...n.data, cascade: effect } } : n;
  });
  const edges = graph.edges.map((e) => {
    if (!e.id.startsWith("fire:")) return e;
    const effect = effects.get(Number(e.id.slice(5)));
    if (!effect) return e;
    const size = particleSize(effect.amountWei);
    return { ...e, data: { ...e.data, particles: { key: playback.key, delayMs: effect.delayMs, color: CASCADE_STROKE[effect.kind], ...size } } };
  });
  return { nodes, edges };
}

/** Signal blue: a dependency relationship, kept apart from the money colours. */
export const SIGNAL_COLOR = "#3b8fe8";
export const SIGNAL_HOP_MS = 900;
export const SIGNAL_TRAVEL_MS = 900;

export interface SignalRipple {
  key: number;
  originId: string;
  /** Node id → hops from the clicked node (0 for the clicked node). */
  hops: Map<string, number>;
  /** Edge id → when the signal enters it, and whether it runs against the edge's direction. */
  edges: Map<string, { delayMs: number; reverse: boolean }>;
}

/**
 * The signal from a clicked node: it spreads over every connection, up and down, one hop at a time,
 * so the whole neighbourhood that depends on (or is depended on by) the node lights up in order.
 */
export function signalRipple(edges: readonly Pick<Edge, "id" | "source" | "target">[], originId: string, key: number): SignalRipple {
  const hops = new Map<string, number>([[originId, 0]]);
  const via = new Map<string, { delayMs: number; reverse: boolean }>();
  let frontier = [originId];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const node of frontier) {
      const depth = hops.get(node)!;
      for (const e of edges) {
        const forward = e.source === node;
        if (!forward && e.target !== node) continue;
        const other = forward ? e.target : e.source;
        if (hops.has(other)) continue;
        hops.set(other, depth + 1);
        via.set(e.id, { delayMs: depth * SIGNAL_HOP_MS, reverse: !forward });
        next.push(other);
      }
    }
    frontier = next;
  }
  return { key, originId, hops, edges: via };
}
