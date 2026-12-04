import type { Edge, Node } from "@xyflow/react";
import type { CascadeKind } from "./cascade";
import {
  ACTION_LABEL,
  type Commitment,
  type Ecosystem,
  Status,
  TriggerKind,
  isLive,
  shortName,
} from "./domain";

export const COLUMN_WIDTH = 330;
export const LEVEL_HEIGHT = 240;
export const CHIP_HEIGHT = 102;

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

export interface PulseEdgeData extends Record<string, unknown> {
  /** Changes whenever the edge should pulse again. */
  pulseKey?: number;
  /** Milliseconds to wait before the pulse starts, so a cascade reads parent-to-child. */
  delayMs?: number;
}

export interface GraphSelection {
  node?: string;
  /** Project ids and commitment ids highlighted by the Blast Radius preview. */
  affectedCommitments: ReadonlySet<number>;
  affectedProjects: ReadonlySet<string>;
}

export interface Pulse {
  /** The commitment that just fired. */
  id: number;
  depth: number;
  seenAt: number;
}

const projectNodeId = (id: string) => `p:${id}`;
const commitmentNodeId = (id: number) => `c:${id}`;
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
  return c.eventKind === 1 ? `${upstream} advisory` : `${upstream} release ≥ ${["Patch", "Minor", "Major", "Critical"][c.minSeverity ?? 0]}`;
};

/** Lays out projects by dependency level and hangs each project's commitments below it. */
export function buildGraph(
  eco: Ecosystem,
  selection: GraphSelection,
  pulses: readonly Pulse[],
): { nodes: Node[]; edges: Edge[] } {
  const levels = levelsOf(eco);
  const byLevel = new Map<number, string[]>();
  for (const p of [...eco.projects].sort((a, b) => a.name.localeCompare(b.name))) {
    const level = levels.get(p.id) ?? 0;
    byLevel.set(level, [...(byLevel.get(level) ?? []), p.id]);
  }
  const widest = Math.max(1, ...[...byLevel.values()].map((ids) => ids.length));

  const nodes: Node[] = [];
  const position = new Map<string, { x: number; y: number }>();
  for (const [level, ids] of byLevel) {
    const rowWidth = ids.length * COLUMN_WIDTH;
    ids.forEach((id, i) => {
      const x = ((widest * COLUMN_WIDTH - rowWidth) / 2) + i * COLUMN_WIDTH;
      position.set(id, { x, y: level * LEVEL_HEIGHT });
    });
  }

  for (const project of eco.projects) {
    const at = position.get(project.id) ?? { x: 0, y: 0 };
    const owned = eco.commitments.filter((c) => c.projectId === project.id);
    const data: ProjectNodeData = {
      kind: "project",
      projectId: project.id,
      name: project.name,
      maintainer: project.maintainers[0] ?? "0x0",
      escrowedWei: owned.filter((c) => isLive(c.status)).reduce((sum, c) => sum + c.escrow, 0n),
      liveCount: owned.filter((c) => isLive(c.status)).length,
      affected: selection.affectedProjects.has(project.id),
      selected: selection.node === projectNodeId(project.id),
    };
    nodes.push({ id: projectNodeId(project.id), type: "project", position: at, data });
  }

  const rowOf = new Map<string, number>();
  for (const c of eco.commitments) {
    const owner = eco.projects.find((p) => p.id === c.projectId);
    const at = position.get(c.projectId) ?? { x: 0, y: 0 };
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
    nodes.push({
      id: commitmentNodeId(c.id),
      type: "commitment",
      position: { x: at.x + 20, y: at.y + 120 + row * CHIP_HEIGHT },
      data,
    });
  }

  const pulseFor = (childId: number): PulseEdgeData => {
    const hit = pulses.find((p) => p.id === childId);
    return hit ? { pulseKey: hit.seenAt, delayMs: hit.depth * 450 } : {};
  };

  const edges: Edge[] = [];
  for (const { downstream, upstream } of eco.dependencies) {
    edges.push({
      id: `dep:${downstream}:${upstream}`,
      source: projectNodeId(upstream),
      target: projectNodeId(downstream),
      type: "pulse",
      label: "depended on by",
      data: {},
      style: { strokeDasharray: "2 6", strokeWidth: 1.5 },
      labelStyle: { fill: "var(--color-muted)", fontSize: 11 },
      labelBgStyle: { fill: "var(--color-bg)" },
    });
  }
  for (const c of eco.commitments) {
    if (c.status === Status.Refunded || c.status === Status.Drained) continue;
    const upstreamTrigger = c.trigger === TriggerKind.UpstreamEvent;
    edges.push({
      id: `fire:${c.id}`,
      source: upstreamTrigger ? projectNodeId(c.source) : commitmentNodeId(c.parentId as number),
      target: commitmentNodeId(c.id),
      type: "pulse",
      data: pulseFor(c.id),
      style: upstreamTrigger ? { stroke: "var(--color-amber)", strokeWidth: 1.5, opacity: 0.6 } : { stroke: "var(--color-cyan)", strokeWidth: 2 },
      animated: false,
      ariaLabel: `${upstreamTrigger ? "event" : "cascade"} trigger of commitment ${c.id} (${ACTION_LABEL[c.action]})`,
    });
  }
  return { nodes, edges };
}
