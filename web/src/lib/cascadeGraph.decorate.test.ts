import type { Edge, Node } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { scheduleCascade, type PlayerState } from "@/hooks/cascadePlayer";
import { LIB_A, PROJECT_B, PROJECT_C, ecosystem } from "@/test-fixtures";
import type { Cascade } from "./cascade";
import {
  CASCADE_STROKE,
  SIGNAL_COLOR,
  SIGNAL_HOP_MS,
  SIGNAL_TRAVEL_MS,
  decorateGraph,
  decorateSignal,
  nodeEffects,
  signalRipple,
} from "./cascadeGraph";

const cascade: Cascade = {
  sourceProjectId: LIB_A,
  mode: "preview",
  totalWei: 0n,
  steps: [
    { commitmentId: 0, parentId: null, depth: 0, kind: "opened", amountWei: 10n ** 18n, projectId: PROJECT_B },
    { commitmentId: 0, parentId: null, depth: 0, kind: "paid", amountWei: 10n ** 18n, projectId: PROJECT_B },
    { commitmentId: 1, parentId: 0, depth: 1, kind: "skipped", amountWei: 0n, projectId: PROJECT_C },
  ],
};
const playback: PlayerState = { key: 7, cascade, schedule: scheduleCascade(cascade), startedAt: 0 };

const graph = (): { nodes: Node[]; edges: Edge[] } => ({
  nodes: [
    { id: `p:${LIB_A}`, type: "project", position: { x: 0, y: 0 }, data: {} },
    { id: `p:${PROJECT_B}`, type: "project", position: { x: 0, y: 0 }, data: {} },
    { id: "c:0", type: "commitment", position: { x: 0, y: 0 }, data: {} },
    { id: "c:1", type: "commitment", position: { x: 0, y: 0 }, data: {} },
  ],
  edges: [
    { id: `dep:${PROJECT_B}:${LIB_A}`, source: `p:${LIB_A}`, target: `p:${PROJECT_B}`, data: {} },
    { id: "fire:0", source: `p:${LIB_A}`, target: "c:0", data: {} },
    { id: "fire:1", source: "c:0", target: "c:1", data: {} },
  ],
});

describe("nodeEffects", () => {
  it("fires each commitment when its first step lands and keeps its final outcome", () => {
    const effects = nodeEffects(playback, ecosystem);
    expect(effects.get(0)).toMatchObject({ key: 7, delayMs: 0, kind: "paid", leftPct: 0 });
    expect(effects.get(1)).toMatchObject({ kind: "skipped", leftPct: 100 });
    expect(effects.get(1)!.delayMs).toBeGreaterThan(0);
  });
});

describe("decorateGraph", () => {
  it("leaves the graph alone when nothing is playing", () => {
    const g = graph();
    expect(decorateGraph(g, null, ecosystem)).toBe(g);
  });

  it("marks the source, the affected commitments and their trigger edges", () => {
    const { nodes, edges } = decorateGraph(graph(), playback, ecosystem);
    expect(nodes.find((n) => n.id === `p:${LIB_A}`)!.data.cascade).toEqual({ key: 7, source: true });
    expect(nodes.find((n) => n.id === `p:${PROJECT_B}`)!.data.cascade).toBeUndefined();
    expect(nodes.find((n) => n.id === "c:0")!.data.cascade).toMatchObject({ kind: "paid" });
    const fire0 = edges.find((e) => e.id === "fire:0")!.data as { particles: { color: string; count: number } };
    expect(fire0.particles.color).toBe(CASCADE_STROKE.paid);
    expect(fire0.particles.count).toBeGreaterThanOrEqual(2);
    expect((edges.find((e) => e.id.startsWith("dep:"))!.data as { particles?: unknown }).particles).toBeUndefined();
  });
});

describe("decorateSignal", () => {
  it("sends blue particles up and down the edges and times each node's ring by distance", () => {
    const g = graph();
    const ripple = signalRipple(g.edges, "c:1", 3);
    const { nodes, edges } = decorateSignal(g, ripple);
    expect(nodes.find((n) => n.id === "c:1")!.data.signal).toEqual({ key: 3, origin: true, delayMs: 0 });
    expect(nodes.find((n) => n.id === "c:0")!.data.signal).toEqual({
      key: 3,
      origin: false,
      delayMs: SIGNAL_TRAVEL_MS,
    });
    expect(nodes.find((n) => n.id === `p:${LIB_A}`)!.data.signal).toMatchObject({
      delayMs: SIGNAL_HOP_MS + SIGNAL_TRAVEL_MS,
    });
    const up = edges.find((e) => e.id === "fire:1")!.data as {
      particles: { reverse: boolean; color: string; fadeOut: boolean };
    };
    expect(up.particles).toMatchObject({ reverse: true, color: SIGNAL_COLOR, fadeOut: true });
  });

  it("is a no-op without a ripple", () => {
    const g = graph();
    expect(decorateSignal(g, null)).toBe(g);
  });
});
