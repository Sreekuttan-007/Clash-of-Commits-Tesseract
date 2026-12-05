import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./signIn";

// Full-page WCAG 2.1 AA scans in a real browser, including colour contrast: the sign-in page and
// every tab, in both themes, on a desktop and a phone viewport. Read-only: no transaction is sent,
// so the seeded chain is left alone.
const TABS = ["Ecosystem", "Create", "Bounty board", "Activity"] as const;
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } } as const;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function violations(page: Page, where: string): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map((v) => `${where}: ${v.id} (${v.nodes.length}) ${v.help}`);
}

for (const [device, viewport] of Object.entries(VIEWPORTS)) {
  for (const theme of ["dark", "light"] as const) {
    test(`sign-in and every tab pass axe (WCAG 2.1 AA): ${theme} theme, ${device}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript((t) => localStorage.setItem("kascade:theme", t), theme);

      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Sign in to Kascade" })).toBeVisible();
      expect(await violations(page, "sign-in")).toEqual([]);

      await signIn(page);
      await expect(page.getByRole("heading", { name: "Kascade: Ecosystem" })).toBeVisible();

      for (const tab of TABS) {
        await page.getByRole("tab", { name: tab }).click();
        await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
        // Let entrance animations settle so contrast is measured on final colours.
        await page.waitForTimeout(600);
        expect(await violations(page, tab)).toEqual([]);
      }

      // Nothing may scroll sideways on a phone: every control has to fit the screen.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
}
