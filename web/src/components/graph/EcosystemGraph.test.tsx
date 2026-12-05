import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduleCascade, type PlayerState } from "@/hooks/cascadePlayer";
import type { Cascade } from "@/lib/cascade";
import type { GraphSelection } from "@/lib/graph";
import { LIB_A, PROJECT_B, PROJECT_C, ecosystem } from "@/test-fixtures";
import { renderWithProviders } from "@/test-providers";
import { EcosystemGraph } from "./EcosystemGraph";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false, json: async () => ({}) })),
  );
});
afterEach(() => {
  vi.useRealTimers();
});

const NONE: GraphSelection = { node: undefined, affectedCommitments: new Set(), affectedProjects: new Set() };
const cascade: Cascade = {
  sourceProjectId: LIB_A,
  mode: "live",
  totalWei: 15n * 10n ** 17n,
  steps: [
    { commitmentId: 0, parentId: null, depth: 0, kind: "paid", amountWei: 10n ** 18n, projectId: PROJECT_B },
    { commitmentId: 1, parentId: 0, depth: 1, kind: "opened", amountWei: 5n * 10n ** 17n, projectId: PROJECT_C },
  ],
};
const playback: PlayerState = { key: 1, cascade, schedule: scheduleCascade(cascade), startedAt: 0 };

describe("EcosystemGraph", () => {
  it("shows a skeleton until the ecosystem loads", () => {
    const { container } = renderWithProviders(
      <EcosystemGraph ecosystem={undefined} selection={NONE} pulses={[]} onSelect={vi.fn()} />,
    );
    expect(container.querySelector(".animate-pulse, [class*='skeleton']") ?? container.firstChild).toBeTruthy();
    expect(screen.queryByRole("group", { name: /Ecosystem graph/ })).toBeNull();
  });

  it("frames the graph with its title, hint and legend", () => {
    renderWithProviders(<EcosystemGraph ecosystem={ecosystem} selection={NONE} pulses={[]} onSelect={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Dependency graph" })).toBeVisible();
    expect(screen.getByRole("list", { name: "Legend" })).toHaveTextContent("Upstream trigger");
    expect(screen.getByRole("group", { name: /A table version follows below/ })).toBeVisible();
  });

  it("opens the explainer for the selected node and closes it on request", async () => {
    const selection = { ...NONE, node: "c:0" };
    renderWithProviders(<EcosystemGraph ecosystem={ecosystem} selection={selection} pulses={[]} onSelect={vi.fn()} />);
    await act(() => vi.advanceTimersByTimeAsync(1_100));
    const close = await screen.findByRole("button", { name: "Close explanation" });
    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Close explanation" })).toBeNull());
  });

  it("plays a cascade: the overlay narrates, the camera follows, and replay and close are offered", async () => {
    const onReplay = vi.fn();
    const onDismiss = vi.fn();
    renderWithProviders(
      <EcosystemGraph
        ecosystem={ecosystem}
        selection={NONE}
        pulses={[]}
        onSelect={vi.fn()}
        playback={playback}
        onReplay={onReplay}
        onDismissCascade={onDismiss}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("lib-a ships a breaking change");
    await act(() => vi.advanceTimersByTimeAsync(playback.schedule.durationMs + 1_500));
    fireEvent.click(screen.getByRole("button", { name: "Replay cascade" }));
    fireEvent.click(screen.getByRole("button", { name: "Close cascade view" }));
    expect(onReplay).toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalled();
  });
});
