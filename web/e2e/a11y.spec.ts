import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Full-page WCAG 2.1 AA scan of every tab in a real browser, including colour contrast,
// in both themes. Read-only: it never sends a transaction, so it leaves the seeded chain alone.
const TABS = ["Ecosystem", "Create", "Bounty board", "Activity"] as const;

for (const theme of ["dark", "light"] as const) {
  test(`every tab passes axe (WCAG 2.1 AA) in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("kascade:theme", t), theme);
    await page.goto("/");
    await page.getByRole("button", { name: "Continue with demo wallet" }).click();
    await expect(page.getByRole("heading", { name: "Kascade" })).toBeVisible();

    for (const tab of TABS) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
      // Let entrance animations settle so contrast is measured on final colours.
      await page.waitForTimeout(600);

      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      const found = results.violations.map((v) => `${tab}: ${v.id} (${v.nodes.length}) ${v.help}`);
      expect(found).toEqual([]);
    }
  });
}
