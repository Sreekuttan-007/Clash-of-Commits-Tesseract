import type { Edge, Node } from "@xyflow/react";
import type { CascadeKind } from "./cascade";
import {
  ACTION_LABEL,
  type Commitment,
  type Ecosystem,
  EventKind,
  type Project,
  SEVERITY_LABEL,
  Severity,
  Status,
  TriggerKind,
  isLive,
  shortName,
} from "./domain";

/** Layout grid, in pixels: one column per project, one row per dependency level. */
const COLUMN_WIDTH = 330;
const LEVEL_HEIGHT = 240;
/** Vertical step between a project's commitment chips. */
const CHIP_HEIGHT = 102;
/** Where a project's first commitment chip sits relative to the project card. */
const CHIP_INSET_X = 20;
const CHIP_OFFSET_Y = 120;
/** Each cascade level's legacy pulse starts this much later than the one above. */
const PULSE_DELAY_PER_DEPTH_MS = 450;

export interface ProjectNodeData extends Record<string, unknown> {
  kind: "project";
  projectId: string;
  name: string;
  /** Address used to colour the maintainer avatar. */
  maintainer: string;
  escrowedWei: bigint;
  liveCount: number;
  affected: boolean;
  selected: boolean;
  /** Set while a cascade plays: this project is where it starts. */
  cascade?: { key: number; source: boolean };
  signal?: NodeSignal;
}

/** A dependency signal reaching this node after a click. */
export interface NodeSignal {
  key: number;
  origin: boolean;
  /** When the signal arrives. */
  delayMs: number;
}

/** What a cascade does to one commitment node while it plays. */
export interface NodeCascade {
  key: number;
  /** When the burst reaches this node. */
  delayMs: number;
  /** The last thing that happens to it in this cascade. */
  kind: CascadeKind;
  amountWei: bigint;
  /** Escrow left afterwards, as a percentage of what it held. */
  leftPct: number;
}

/** What a commitment card needs to draw itself. */
export interface CommitmentNodeData extends Record<string, unknown> {
  kind: "commitment";
  commitment: Commitment;
  ownerName: string;
  affected: boolean;
  selected: boolean;
  /** Short phrase for the WHEN part, e.g. "lib-a ≥ Major release". */
  when: string;
  cascade?: NodeCascade;
  signal?: NodeSignal;
}

/** What an edge needs to draw a pulse. */
export interface PulseEdgeData extends Record<string, unknown> {
  /** Changes whenever the edge should pulse again. */
  pulseKey?: number;
  /** Milliseconds to wait before the pulse starts, so a cascade reads parent-to-child. */
  delayMs?: number;
}

/** What the graph highlights: the selected node and the blast radius. */
export interface GraphSelection {
  node?: string;
  /** Project ids and commitment ids highlighted by the Blast Radius preview. */
  affectedCommitments: ReadonlySet<number>;
  affectedProjects: ReadonlySet<string>;
}

/** A live pulse along an edge, after a commitment fired. */
export interface Pulse {
  /** The commitment that just fired. */
  id: number;
  depth: number;
  seenAt: number;
}

const projectNodeId = (id: string) => `p:${id}`;
const commitmentNodeId = (id: number) => `c:${id}`;
/** Splits a node id (`p:<projectId>` or `c:<commitmentId>`) into its type and id. */
export const parseNodeId = (nodeId: string): { type: "project" | "commitment"; id: string } => {
  const [prefix, ...rest] = nodeId.split(":");
  return { type: prefix === "p" ? "project" : "commitment", id: rest.join(":") };
};

/** Depth of each project in the dependency graph: roots (no upstream) are 0. */
function levelsOf(eco: Ecosystem): Map<string, number> {
  const upstreamsOf = new Map<string, string[]>();
  for (const { downstream, upstream } of eco.dependencies) {
    upstreamsOf.set(downstream, [...(upstreamsOf.get(downstream) ?? []), upstream]);
  }
  const levels = new Map<string, number>();
  const visit = (id: string, trail: Set<string>): number => {
    const known = levels.get(id);
    if (known !== undefined) return known;
    if (trail.has(id)) return 0; // a dependency cycle is a data error; do not loop forever
    trail.add(id);
    const level = Math.max(-1, ...(upstreamsOf.get(id) ?? []).map((up) => visit(up, trail))) + 1;
    levels.set(id, level);
    return level;
  };
  for (const p of eco.projects) visit(p.id, new Set());
  return levels;
}

const whenLabel = (c: Commitment, eco: Ecosystem): string => {
  if (c.parentId !== null) return `#${c.parentId} pays out`;
  const upstream = shortName(eco.projects.find((p) => p.id === c.source)?.name ?? "upstream");
  return c.eventKind === EventKind.Advisory
    ? `${upstream} advisory`
    : `${upstream} release ≥ ${SEVERITY_LABEL[c.minSeverity ?? Severity.Patch]}`;
};

interface Position {
  x: number;
  y: number;
}
const ORIGIN: Position = { x: 0, y: 0 };

/** Projects grouped by dependency level (alphabetical within a level), each row centred on the widest. */
function projectPositions(eco: Ecosystem): Map<string, Position> {
  const levels = levelsOf(eco);
  const byLevel = new Map<number, string[]>();
  for (const p of [...eco.projects].sort((a, b) => a.name.localeCompare(b.name))) {
    const level = levels.get(p.id) ?? 0;
    byLevel.set(level, [...(byLevel.get(level) ?? []), p.id]);
  }
  const widest = Math.max(1, ...[...byLevel.values()].map((ids) => ids.length));
  const position = new Map<string, Position>();
  for (const [level, ids] of byLevel) {
    const rowWidth = ids.length * COLUMN_WIDTH;
    ids.forEach((id, i) => {
      position.set(id, { x: (widest * COLUMN_WIDTH - rowWidth) / 2 + i * COLUMN_WIDTH, y: level * LEVEL_HEIGHT });
    });
  }
  return position;
}

function projectNode(project: Project, eco: Ecosystem, at: Position, selection: GraphSelection): Node {
  const live = eco.commitments.filter((c) => c.projectId === project.id && isLive(c.status));
  const data: ProjectNodeData = {
    kind: "project",
    projectId: project.id,
    name: project.name,
    maintainer: project.maintainers[0] ?? "0x0",
    escrowedWei: live.reduce((sum, c) => sum + c.escrow, 0n),
    liveCount: live.length,
    affected: selection.affectedProjects.has(project.id),
    selected: selection.node === projectNodeId(project.id),
  };
  return { id: projectNodeId(project.id), type: "project", position: at, data };
}

/** Each project's commitments as chips stacked under its card, in id order. */
function commitmentNodes(eco: Ecosystem, position: Map<string, Position>, selection: GraphSelection): Node[] {
  const rowOf = new Map<string, number>();
  return eco.commitments.map((c) => {
    const owner = eco.projects.find((p) => p.id === c.projectId);
    const at = position.get(c.projectId) ?? ORIGIN;
    const row = rowOf.get(c.projectId) ?? 0;
    rowOf.set(c.projectId, row + 1);
    const data: CommitmentNodeData = {
      kind: "commitment",
      commitment: c,
      ownerName: owner ? shortName(owner.name) : "?",
      affected: selection.affectedCommitments.has(c.id),
      selected: selection.node === commitmentNodeId(c.id),
      when: whenLabel(c, eco),
    };
    return {
      id: commitmentNodeId(c.id),
      type: "commitment",
      position: { x: at.x + CHIP_INSET_X, y: at.y + CHIP_OFFSET_Y + row * CHIP_HEIGHT },
      data,
    };
  });
}

/** Dashed "depended on by" edges from each upstream to its dependents. */
function dependencyEdges(eco: Ecosystem): Edge[] {
  return eco.dependencies.map(({ downstream, upstream }) => ({
    id: `dep:${downstream}:${upstream}`,
    source: projectNodeId(upstream),
    target: projectNodeId(downstream),
    type: "pulse",
    label: "depended on by",
    data: {},
    style: { strokeDasharray: "2 6", strokeWidth: 1.5 },
    labelStyle: { fill: "var(--color-muted)", fontSize: 11 },
    labelBgStyle: { fill: "var(--color-bg)" },
  }));
}

/** What fires each live commitment: its upstream project (amber) or its parent commitment (cascade). */
function triggerEdges(eco: Ecosystem, pulses: readonly Pulse[]): Edge[] {
  const pulseFor = (childId: number): PulseEdgeData => {
    const hit = pulses.find((p) => p.id === childId);
    return hit ? { pulseKey: hit.seenAt, delayMs: hit.depth * PULSE_DELAY_PER_DEPTH_MS } : {};
  };
  return eco.commitments
    .filter((c) => c.status !== Status.Refunded && c.status !== Status.Drained)
    .map((c) => {
      const upstreamTrigger = c.trigger === TriggerKind.UpstreamEvent;
      return {
        id: `fire:${c.id}`,
        source: upstreamTrigger || c.parentId === null ? projectNodeId(c.source) : commitmentNodeId(c.parentId),
        target: commitmentNodeId(c.id),
        type: "pulse",
        data: pulseFor(c.id),
        style: upstreamTrigger
          ? { stroke: "var(--color-amber)", strokeWidth: 1.5, opacity: 0.6 }
          : { stroke: "var(--color-cyan)", strokeWidth: 2 },
        animated: false,
        ariaLabel: `${upstreamTrigger ? "event" : "cascade"} trigger of commitment ${c.id} (${ACTION_LABEL[c.action]})`,
      };
    });
}

/** Lays out projects by dependency level and hangs each project's commitments below it. */
export function buildGraph(
  eco: Ecosystem,
  selection: GraphSelection,
  pulses: readonly Pulse[],
): { nodes: Node[]; edges: Edge[] } {
  const position = projectPositions(eco);
  const nodes = [
    ...eco.projects.map((project) => projectNode(project, eco, position.get(project.id) ?? ORIGIN, selection)),
    ...commitmentNodes(eco, position, selection),
  ];
  return { nodes, edges: [...dependencyEdges(eco), ...triggerEdges(eco, pulses)] };
}
