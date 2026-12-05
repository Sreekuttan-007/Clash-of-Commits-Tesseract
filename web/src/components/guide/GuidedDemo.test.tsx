import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO } from "@/lib/demoScript";
import { Status, type Ecosystem } from "@/lib/domain";
import { ecosystem } from "@/test-fixtures";
import { GuidedDemo } from "./GuidedDemo";

const runner = vi.hoisted(() => ({
  run: vi.fn(),
  reset: vi.fn(() => Promise.resolve()),
  running: undefined as string | undefined,
  acknowledged: new Set<string>(),
}));
vi.mock("wagmi", () => ({ useReadContract: () => ({ data: undefined }) }));
vi.mock("@/hooks/deployment", () => ({ useContracts: () => ({ blast: {} }) }));
vi.mock("@/hooks/useDemoRunner", () => ({ useDemoRunner: () => runner }));

function seeded(statuses: Partial<Record<number, Status>> = {}): Ecosystem {
  const base = ecosystem.commitments[0]!;
  return {
    ...ecosystem,
    commitments: [0, 1, 2, 3, 4].map((id) => ({ ...base, id, status: statuses[id] ?? Status.Open })),
  };
}
const renderGuide = (eco = seeded()) =>
  render(<GuidedDemo ecosystem={eco} activity={[]} onPlay={vi.fn()} onShowGraph={vi.fn()} onReset={vi.fn()} />);

beforeEach(() => {
  runner.run.mockClear();
  runner.reset.mockClear();
  runner.acknowledged = new Set();
});

describe("GuidedDemo", () => {
  it("marks the current step, gives its talk track and runs it", async () => {
    const { container } = renderGuide();
    expect(document.querySelector('[aria-current="step"]')).toHaveTextContent("Meet the ecosystem");
    expect(screen.getByText(/upstream library/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Done, next step" }));
    expect(runner.run).toHaveBeenCalledWith(expect.objectContaining({ id: "tour" }));

    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("labels the Run button with what it will do", () => {
    runner.acknowledged = new Set(["tour", "preview"]);
    renderGuide(seeded({ [DEMO.migrationBountyB]: Status.Submitted }));
    expect(screen.getByRole("button", { name: "Run as project-b maintainer" })).toBeEnabled();
    expect(screen.getAllByText("(done)")).toHaveLength(4);
  });

  it("asks for a reset before the advisory track when the chain has moved", async () => {
    renderGuide(seeded({ [DEMO.migrationBountyB]: Status.Executed }));
    await userEvent.click(screen.getByRole("button", { name: "Security advisory" }));
    expect(screen.getByRole("button", { name: "Security advisory" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("note")).toHaveTextContent("Reset the demo first");
    expect(screen.queryByRole("button", { name: /Send the advisory webhook/ })).toBeNull();
  });

  it("resets only on a second click", async () => {
    renderGuide();
    await userEvent.click(screen.getByRole("button", { name: "Reset demo" }));
    expect(runner.reset).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Click again to reset the demo" }));
    expect(runner.reset).toHaveBeenCalledOnce();
    expect(await screen.findByRole("button", { name: "Reset demo" })).toBeEnabled();
  });
});
