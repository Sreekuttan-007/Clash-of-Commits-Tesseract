import { render } from "@testing-library/react";
import axe from "axe-core";
import { describe, expect, it, vi } from "vitest";
import { CommitmentBuilder } from "@/components/CommitmentBuilder";
import { GraphTable } from "@/components/GraphTable";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ecosystem, LIB_A, PROJECT_B, projects } from "@/test-fixtures";

// Automated WCAG 2.1 A/AA checks with axe-core. Colour contrast is skipped here because jsdom
// has no layout or computed colours; contrast is checked from the real theme tokens in
// lib/theme.test.tsx and in the browser by the Playwright accessibility spec.
async function violations(container: HTMLElement) {
  const results = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    rules: { "color-contrast": { enabled: false } },
  });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} element(s))`);
}

describe("accessibility (axe-core, WCAG 2.1 AA)", () => {
  it("the commitment builder has no violations", async () => {
    const { container } = render(
      <CommitmentBuilder
        projects={projects}
        commitments={ecosystem.commitments}
        maintainedProjects={projects.filter((p) => p.id === PROJECT_B)}
        dependenciesOf={(id) => (id === PROJECT_B ? projects.filter((p) => p.id === LIB_A) : [])}
        conditionAddress="0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6"
        onSubmit={vi.fn()}
      />,
    );
    expect(await violations(container)).toEqual([]);
  });

  it("the screen-reader table of the graph has no violations", async () => {
    const { container } = render(<GraphTable ecosystem={ecosystem} onSelect={vi.fn()} />);
    expect(await violations(container)).toEqual([]);
  });

  it("the theme toggle has no violations", async () => {
    const { container } = render(<ThemeToggle />);
    expect(await violations(container)).toEqual([]);
  });
});
