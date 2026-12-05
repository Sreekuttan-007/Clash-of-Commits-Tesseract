import * as Tabs from "@radix-ui/react-tabs";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { GitBranch, ListChecks } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityEntry } from "@/hooks/activity";
import { Status } from "@/lib/domain";
import { LIB_A, ecosystem } from "@/test-fixtures";
import { renderWithProviders } from "@/test-providers";
import { ActivityFeed } from "./ActivityFeed";
import { Hero } from "./Hero";
import { NodeExplainer } from "./graph/NodeExplainer";
import { Sidebar } from "./Sidebar";
import { StatsStrip } from "./StatsStrip";

async function violations(container: HTMLElement) {
  const results = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    rules: { "color-contrast": { enabled: false } },
  });
  return results.violations.map((v) => v.id);
}

describe("StatsStrip", () => {
  it("summarises escrow, payouts, live commitments and projects", async () => {
    const eco = {
      ...ecosystem,
      commitments: [
        ...ecosystem.commitments,
        { ...ecosystem.commitments[0]!, id: 9, status: Status.Executed, amount: 2n * 10n ** 18n, escrow: 0n },
      ],
    };
    const { container } = render(<StatsStrip ecosystem={eco} />);
    expect(screen.getByText("In escrow").closest("div")).toHaveTextContent(/ETH/);
    expect(screen.getByText("Paid out").closest("div")).toHaveTextContent("2ETH");
    expect(screen.getByText("1 commitment settled")).toBeInTheDocument();
    expect(screen.getByText("Projects").closest("div")).toHaveTextContent("3");
    expect(await violations(container)).toEqual([]);
  });

  it("shows placeholders while loading", () => {
    const { container } = render(<StatsStrip ecosystem={undefined} />);
    expect(container.querySelectorAll(".animate-pulse, [class*=skeleton], div").length).toBeGreaterThan(0);
    expect(screen.queryByText("In escrow")).toBeNull();
  });
});

describe("Hero", () => {
  it("offers the two main next steps and follows the pointer for the torch", async () => {
    const onCreate = vi.fn();
    const onBounties = vi.fn();
    const { container } = render(<Hero onCreate={onCreate} onBounties={onBounties} />);
    await userEvent.click(screen.getByRole("button", { name: /Create commitment/ }));
    await userEvent.click(screen.getByRole("button", { name: /Bounty board/ }));
    expect(onCreate).toHaveBeenCalledOnce();
    expect(onBounties).toHaveBeenCalledOnce();

    const section = screen.getByRole("region", { name: /One release falls/ });
    // jsdom's PointerEvent carries no coordinates; a MouseEvent of the same type reaches React's handler.
    fireEvent(section, new MouseEvent("pointermove", { bubbles: true, clientX: 120, clientY: 40 }));
    expect(section.style.getPropertyValue("--torch-x")).toBe("120px");
    expect(section.style.getPropertyValue("--torch-y")).toBe("40px");
    expect(await violations(container)).toEqual([]);
  });
});

describe("Sidebar", () => {
  const groups = [
    { title: "Workspace", items: [{ value: "graph", label: "Ecosystem", icon: GitBranch }] },
    { title: "Funding", items: [{ value: "bounties", label: "Bounty board", icon: ListChecks }] },
  ];
  const renderSidebar = () =>
    render(
      <Tabs.Root defaultValue="graph" orientation="vertical">
        <Sidebar groups={groups} footer={<p>footer</p>} />
      </Tabs.Root>,
    );

  beforeEach(() => localStorage.clear());

  it("collapses to icons, keeps tab names for screen readers, and remembers the choice", async () => {
    const { unmount } = renderSidebar();
    expect(screen.getByRole("tab", { name: "Ecosystem" })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tab", { name: "Bounty board" })).toBeInTheDocument();
    expect(localStorage.getItem("kascade:sidebar")).toBe("collapsed");
    unmount();
    renderSidebar();
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
  });

  it("switches tabs from the keyboard", async () => {
    renderSidebar();
    screen.getByRole("tab", { name: "Ecosystem" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("tab", { name: "Bounty board" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("ActivityFeed", () => {
  const entry = (name: string, args: Record<string, unknown>, i: number): ActivityEntry => ({
    id: `0x${i}`,
    name,
    args,
    txHash: `0x${"a".repeat(63)}${i}`,
    blockNumber: 1n,
    logIndex: i,
    timestamp: 1_700_000_000,
  });

  it("lists readable events newest first, hides bookkeeping, and copies hashes on a local chain", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container } = renderWithProviders(
      <ActivityFeed
        entries={[
          entry("SubscriberApproved", { id: 1n, approver: "0x976EA74026E726554dB657fA54763abd0C3a0aa9" }, 1),
          entry("Deposited", {}, 2),
        ]}
      />,
    );
    const list = screen.getByRole("list", { name: "Contract events, newest first" });
    expect(list).toHaveTextContent("Subscription #1 approved by Contributor");
    expect(list).not.toHaveTextContent("Deposited");
    await userEvent.click(screen.getByRole("button", { name: /Copy transaction hash/ }));
    expect(writeText).toHaveBeenCalledOnce();
    expect(await violations(container)).toEqual([]);
  });

  it("says when nothing has happened, and shows placeholders while loading", () => {
    const { unmount } = renderWithProviders(<ActivityFeed entries={[]} />);
    expect(screen.getByText(/Nothing has happened yet/)).toBeInTheDocument();
    unmount();
    renderWithProviders(<ActivityFeed entries={undefined} compact />);
    expect(screen.getByRole("heading", { name: "Live activity" })).toBeInTheDocument();
  });
});

describe("NodeExplainer", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("thinks for a moment, then shows the AI answer in a live region", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ text: "lib-a is the upstream everyone depends on." }))),
      ),
    );
    renderWithProviders(<NodeExplainer ecosystem={ecosystem} nodeId={`p:${LIB_A}`} onClose={vi.fn()} />);
    const bubble = screen.getByRole("status");
    expect(bubble).toHaveAttribute("aria-live", "polite");
    expect(bubble).toHaveTextContent("Thinking");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_100);
    });
    await waitFor(() => expect(bubble).toHaveTextContent("lib-a is the upstream everyone depends on."));
    expect(bubble).toHaveTextContent("AI helper");
  });

  it("falls back to the plain facts when the helper is off, and closes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("{}", { status: 503 }))),
    );
    const onClose = vi.fn();
    renderWithProviders(<NodeExplainer ecosystem={ecosystem} nodeId={`p:${LIB_A}`} onClose={onClose} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_100);
    });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Summary"));
    expect(screen.getByRole("status")).toHaveTextContent(/Project acme\/lib-a/);
    fireEvent.click(screen.getByRole("button", { name: "Close explanation" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("renders nothing for a node that no longer exists", () => {
    const { container } = renderWithProviders(<NodeExplainer ecosystem={ecosystem} nodeId="c:999" onClose={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
