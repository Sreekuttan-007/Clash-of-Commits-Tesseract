import { ReactFlowProvider, Position, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduleCascade, type PlayerState } from "@/hooks/cascadePlayer";
import type { Cascade } from "@/lib/cascade";
import type { GraphSelection } from "@/lib/graph";
import { LIB_A, PROJECT_B, PROJECT_C, ecosystem } from "@/test-fixtures";
import { CommitmentNode, ProjectNode } from "./nodes";
import { PulseEdge } from "./PulseEdge";
import { useExplainerBubble, useGraphModel, useSizedNodes, useTilt } from "./useGraphModel";

const NONE: GraphSelection = { node: undefined, affectedCommitments: new Set(), affectedProjects: new Set() };
const cascade: Cascade = {
  sourceProjectId: LIB_A,
  mode: "live",
  totalWei: 15n * 10n ** 17n,
  steps: [
    { commitmentId: 0, parentId: null, depth: 0, kind: "paid", amountWei: 10n ** 18n, projectId: PROJECT_B },
    { commitmentId: 1, parentId: 0, depth: 1, kind: "skipped", amountWei: 0n, projectId: PROJECT_C },
  ],
};
const playback: PlayerState = { key: 7, cascade, schedule: scheduleCascade(cascade), startedAt: 0 };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // jsdom has no SMIL: give SVG animations the method the burst calls to start them.
  (Element.prototype as unknown as { beginElement: () => void }).beginElement = vi.fn();
});
afterEach(() => vi.useRealTimers());

/** The graph model as the canvas would draw it. */
const model = (over: Partial<Parameters<typeof useGraphModel>[0]> = {}) =>
  renderHook(() =>
    useGraphModel({ ecosystem, selection: NONE, pulses: [], onSelect: vi.fn(), playback: null, ...over }),
  ).result;

const drawNode = (node: Node) => {
  const Component = node.type === "project" ? ProjectNode : CommitmentNode;
  return render(
    <ReactFlowProvider>
      <Component {...({ id: node.id, data: node.data } as unknown as NodeProps)} />
    </ReactFlowProvider>,
  );
};

const drawEdge = (edge: Edge, reduced = false) => {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduced && q.includes("reduce"),
    addEventListener() {},
    removeEventListener() {},
  }));
  const props = {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceX: 0,
    sourceY: 0,
    targetX: 100,
    targetY: 120,
    sourcePosition: Position.Bottom,
    targetPosition: Position.Top,
    data: edge.data,
    label: edge.label,
    style: edge.style,
  } as unknown as EdgeProps;
  return render(
    <ReactFlowProvider>
      <svg>
        <PulseEdge {...props} />
      </svg>
    </ReactFlowProvider>,
  );
};

describe("useGraphModel and the node cards", () => {
  it("lays out every project and commitment, each clickable, and sends a signal from a click", () => {
    const onSelect = vi.fn();
    const result = model({ onSelect });
    const ids = result.current.nodes.map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining([`p:${LIB_A}`, `p:${PROJECT_B}`, "c:0", "c:1"]));

    drawNode(result.current.nodes.find((n) => n.id === `p:${LIB_A}`)!);
    fireEvent.click(screen.getByRole("button", { name: /acme\/lib-a/ }));
    expect(onSelect).toHaveBeenCalledWith(`p:${LIB_A}`);
    // The click sends a signal ripple out over the edges.
    expect(result.current.edges.some((e) => (e.data as { particles?: unknown })?.particles)).toBe(true);
  });

  it("draws a commitment card with its status, trigger and escrow", () => {
    const result = model();
    const { container } = drawNode(result.current.nodes.find((n) => n.id === "c:0")!);
    expect(screen.getByRole("button", { name: /Commitment #0/ })).toHaveTextContent("1 ETH");
    expect(container.textContent).toMatch(/When/);
  });

  it("marks a playing cascade on its nodes and edges", () => {
    const result = model({ playback });
    const paid = result.current.nodes.find((n) => n.id === "c:0")!;
    drawNode(paid);
    expect(screen.getByRole("button", { name: /Commitment #0/, hidden: true })).toHaveClass("kc-fire");
    const skipped = result.current.nodes.find((n) => n.id === "c:1")!;
    drawNode(skipped);
    expect(document.querySelector(".kc-skip")).not.toBeNull();
    const source = result.current.nodes.find((n) => n.id === `p:${LIB_A}`)!;
    expect(() => drawNode(source)).not.toThrow();
  });
});

describe("PulseEdge", () => {
  it("runs particles along an edge during a cascade, and only a static glow with reduced motion", () => {
    const result = model({ playback });
    const edge = result.current.edges.find((e) => (e.data as { particles?: unknown })?.particles)!;
    const moving = drawEdge(edge);
    expect(moving.container.querySelectorAll("circle").length).toBeGreaterThan(0);
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    moving.unmount();
    const still = drawEdge(edge, true);
    expect(still.container.querySelectorAll("circle")).toHaveLength(0);
  });

  it("draws a plain dependency edge with its label, and a pulse dot when a commitment fires", () => {
    const result = model();
    const plain = result.current.edges[0]!;
    const { container, unmount } = drawEdge({ ...plain, label: "depends on" });
    expect(container).toHaveTextContent("depends on");
    unmount();
    const pulsing = drawEdge({
      ...plain,
      label: undefined,
      data: { ...(plain.data ?? {}), pulseKey: 3, delayMs: 200 },
    });
    expect(pulsing.container.querySelector("circle")).not.toBeNull();
  });
});

describe("graph hooks", () => {
  it("tilts the canvas while a cascade plays, then lies flat again", () => {
    const { result, rerender } = renderHook(({ p, reduced }) => useTilt(p, reduced), {
      initialProps: { p: playback, reduced: false },
    });
    expect(result.current).toBe(true);
    act(() => {
      vi.advanceTimersByTime(playback.schedule.durationMs + 1_000);
    });
    expect(result.current).toBe(false);
    rerender({ p: playback, reduced: true });
    expect(result.current).toBe(false);
  });

  it("keeps measured sizes across rebuilds", () => {
    const first: Node[] = [{ id: "a", position: { x: 0, y: 0 }, data: {} }];
    const { result, rerender } = renderHook(({ nodes }) => useSizedNodes(nodes), { initialProps: { nodes: first } });
    act(() => result.current.onNodesChange([{ id: "a", type: "dimensions", dimensions: { width: 10, height: 20 } }]));
    rerender({ nodes: [{ id: "a", position: { x: 5, y: 0 }, data: { x: 1 } }] });
    expect(result.current.sizedNodes[0]).toMatchObject({ position: { x: 5 }, measured: { width: 10, height: 20 } });
  });

  it("closes the explainer until another node is chosen", () => {
    const { result, rerender } = renderHook(({ node }) => useExplainerBubble(node), {
      initialProps: { node: "c:0" },
    });
    expect(result.current.open).toBe(true);
    act(() => result.current.close());
    expect(result.current.open).toBe(false);
    rerender({ node: "c:1" });
    expect(result.current.open).toBe(true);
  });
});
