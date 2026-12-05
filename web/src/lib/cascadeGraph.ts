import type { Edge, Node } from "@xyflow/react";
import type { CascadeKind, CascadeStep, PlayerState } from "./cascade";
import type { Commitment, Ecosystem } from "./domain";
import type { NodeCascade } from "./graph";

/** Coral: escrow lent away by the circuit breaker. Same in both themes. */
const CORAL = "#e8806d";

/** Colour of each cascade outcome, shared by edge particles and node effects. */
export const CASCADE_STROKE: Record<CascadeKind, string> = {
  opened: "var(--color-amber)",
  paid: "var(--color-ok)",
  paused: CORAL,
  drained: CORAL,
  resumed: "var(--color-cyan)",
  skipped: "var(--color-muted)",
};

const WEI_PER_ETH = 1e18;
const MIN_PARTICLES = 2;
const MAX_PARTICLES = 8;
const MIN_WIDTH_PX = 2;
const MAX_WIDTH_PX = 5;
/** Amount at which particles reach their maximum (10 ETH); below it they grow on a log scale. */
const FULL_SCALE_ETH = 10;
const LOG_STEPS_PER_ETH = 100;

/** More ETH, more and thicker particles: 2 to 8 particles, 2 to 5 px, on a log scale. */
export function particleSize(amountWei: bigint): { count: number; width: number } {
  const eth = Number(amountWei) / WEI_PER_ETH;
  const scale = Math.min(
    1,
    Math.log10(eth * LOG_STEPS_PER_ETH + 1) / Math.log10(FULL_SCALE_ETH * LOG_STEPS_PER_ETH + 1),
  );
  return {
    count: Math.round(MIN_PARTICLES + (MAX_PARTICLES - MIN_PARTICLES) * scale),
    width: Math.round((MIN_WIDTH_PX + (MAX_WIDTH_PX - MIN_WIDTH_PX) * scale) * 10) / 10,
  };
}

const FULL_PCT = 100;
/** Outcomes that leave a commitment's escrow where it was. */
const ESCROW_UNTOUCHED = new Set<CascadeKind>(["opened", "skipped", "resumed"]);
/** Outcomes that move `amountWei` out of escrow. */
const ESCROW_MOVED = new Set<CascadeKind>(["paid", "paused"]);

/** Share of the commitment's escrow left after this step, 0-100. */
function escrowLeftPct(step: CascadeStep, commitment: Commitment | undefined): number {
  if (ESCROW_UNTOUCHED.has(step.kind)) return FULL_PCT;
  if (step.kind === "drained") return 0;
  const full = commitment && commitment.amount > 0n ? commitment.amount : step.amountWei || 1n;
  const moved = ESCROW_MOVED.has(step.kind) ? step.amountWei : 0n;
  return Math.max(0, Math.min(FULL_PCT, Number(((full - moved) * BigInt(FULL_PCT)) / full)));
}

/** Per commitment: when the burst reaches it (its first step) and how it ends up (its last step). */
export function nodeEffects(playback: PlayerState, eco: Ecosystem): Map<number, NodeCascade> {
  const { cascade, schedule, key } = playback;
  const effects = new Map<number, NodeCascade>();
  cascade.steps.forEach((step, i) => {
    const commitment = eco.commitments.find((x) => x.id === step.commitmentId);
    effects.set(step.commitmentId, {
      key,
      delayMs: effects.get(step.commitmentId)?.delayMs ?? schedule.startMs[i] ?? 0,
      kind: step.kind,
      amountWei: step.amountWei,
      leftPct: escrowLeftPct(step, commitment),
    });
  });
  return effects;
}

/** Adds a click's dependency signal: blue rings on the nodes it reaches, blue particles on its path. */
export function decorateSignal(
  graph: { nodes: Node[]; edges: Edge[] },
  ripple: SignalRipple | null,
): { nodes: Node[]; edges: Edge[] } {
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
    const particles = {
      key: ripple.key,
      delayMs: hit.delayMs,
      count: 3,
      width: 2.5,
      color: SIGNAL_COLOR,
      travelS: SIGNAL_TRAVEL_MS / 1000,
      reverse: hit.reverse,
      fadeOut: true,
    };
    return { ...e, data: { ...e.data, particles } };
  });
  return { nodes, edges };
}

/** Adds the playing cascade to a built graph: node effects, edge particles and the shockwave source. */
export function decorateGraph(
  graph: { nodes: Node[]; edges: Edge[] },
  playback: PlayerState | null,
  eco: Ecosystem,
): { nodes: Node[]; edges: Edge[] } {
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
    return {
      ...e,
      data: {
        ...e.data,
        particles: { key: playback.key, delayMs: effect.delayMs, color: CASCADE_STROKE[effect.kind], ...size },
      },
    };
  });
  return { nodes, edges };
}

/** Signal blue: a dependency relationship, kept apart from the money colours. */
export const SIGNAL_COLOR = "#3b8fe8";
export const SIGNAL_HOP_MS = 900;
export const SIGNAL_TRAVEL_MS = 900;

/** The signal sent out from a clicked node, as hop distances and timed edges. */
export interface SignalRipple {
  key: number;
  originId: string;
  /** Node id → hops from the clicked node (0 for the clicked node). */
  hops: Map<string, number>;
  /** Edge id → when the signal enters it, and whether it runs against the edge's direction. */
  edges: Map<string, { delayMs: number; reverse: boolean }>;
}

/** The breadth-first search's running state: hops so far, the edges the signal took, the next frontier. */
interface Spread {
  hops: Map<string, number>;
  via: Map<string, { delayMs: number; reverse: boolean }>;
  next: string[];
}

/** One breadth-first step: every unvisited neighbour of `node` is reached one hop later. */
function spreadFrom(node: string, edges: readonly Pick<Edge, "id" | "source" | "target">[], spread: Spread): void {
  const depth = spread.hops.get(node) ?? 0;
  for (const e of edges) {
    const forward = e.source === node;
    if (!forward && e.target !== node) continue;
    const other = forward ? e.target : e.source;
    if (spread.hops.has(other)) continue;
    spread.hops.set(other, depth + 1);
    spread.via.set(e.id, { delayMs: depth * SIGNAL_HOP_MS, reverse: !forward });
    spread.next.push(other);
  }
}

/**
 * The signal from a clicked node: it spreads over every connection, up and down, one hop at a time,
 * so the whole neighbourhood that depends on (or is depended on by) the node lights up in order.
 */
export function signalRipple(
  edges: readonly Pick<Edge, "id" | "source" | "target">[],
  originId: string,
  key: number,
): SignalRipple {
  const hops = new Map<string, number>([[originId, 0]]);
  const via = new Map<string, { delayMs: number; reverse: boolean }>();
  let frontier = [originId];
  while (frontier.length > 0) {
    const spread: Spread = { hops, via, next: [] };
    for (const node of frontier) spreadFrom(node, edges, spread);
    frontier = spread.next;
  }
  return { key, originId, hops, edges: via };
}
