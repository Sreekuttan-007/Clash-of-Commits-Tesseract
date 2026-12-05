import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRAVEL_MS, scheduleCascade, type PlayerState } from "@/hooks/cascadePlayer";
import type { Cascade } from "@/lib/cascade";
import { LIB_A, PROJECT_B, PROJECT_C, ecosystem } from "@/test-fixtures";
import { CascadeOverlay } from "./CascadeOverlay";

const cascade: Cascade = {
  sourceProjectId: LIB_A,
  mode: "preview",
  totalWei: 15n * 10n ** 17n,
  steps: [
    { commitmentId: 0, parentId: null, depth: 0, kind: "paid", amountWei: 10n ** 18n, projectId: PROJECT_B },
    { commitmentId: 1, parentId: 0, depth: 1, kind: "paid", amountWei: 5n * 10n ** 17n, projectId: PROJECT_C },
  ],
};
const playback = (c: Cascade = cascade): PlayerState => ({
  key: 1,
  cascade: c,
  schedule: scheduleCascade(c),
  startedAt: 0,
});

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

describe("CascadeOverlay", () => {
  it("narrates the cascade step by step and marks a dry run", () => {
    render(<CascadeOverlay playback={playback()} ecosystem={ecosystem} onReplay={vi.fn()} onDismiss={vi.fn()} />);
    const narration = screen.getByRole("status");
    expect(narration).toHaveAttribute("aria-live", "polite");
    expect(narration).toHaveTextContent("Dry run, nothing is sent");
    expect(narration).toHaveTextContent("lib-a would ship a breaking change");
    expect(narration).not.toHaveTextContent("pays 1 ETH");

    act(() => {
      vi.advanceTimersByTime(TRAVEL_MS + 10);
    });
    expect(narration).toHaveTextContent("project-b #0 pays 1 ETH");
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(narration).toHaveTextContent("project-c #1 pays 0.5 ETH");
    expect(screen.getByText(/2 payouts across 2 levels/)).toBeInTheDocument();
  });

  it("says 'ships' for a live cascade and has no dry-run badge", () => {
    render(
      <CascadeOverlay
        playback={playback({ ...cascade, mode: "live" })}
        ecosystem={ecosystem}
        onReplay={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("lib-a ships a breaking change");
    expect(screen.queryByText(/Dry run/)).toBeNull();
  });

  it("replays and closes from labelled buttons", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onReplay = vi.fn();
    const onDismiss = vi.fn();
    render(<CascadeOverlay playback={playback()} ecosystem={ecosystem} onReplay={onReplay} onDismiss={onDismiss} />);
    await user.click(screen.getByRole("button", { name: "Replay cascade" }));
    await user.click(screen.getByRole("button", { name: "Close cascade view" }));
    expect(onReplay).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("has no WCAG violations", async () => {
    vi.useRealTimers();
    const { container } = render(
      <CascadeOverlay playback={playback()} ecosystem={ecosystem} onReplay={vi.fn()} onDismiss={vi.fn()} />,
    );
    const results = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});
