import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./signIn";

// Full-page WCAG 2.2 AA and best-practice scans in a real browser, including colour contrast: the sign-in page and
// every tab, in both themes, on a desktop and a phone viewport. Read-only: no transaction is sent,
// so the seeded chain is left alone.
const TABS = ["Ecosystem", "Create", "Bounty board", "Activity"] as const;
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } } as const;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

async function violations(page: Page, where: string): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  // Name the offending elements, so a failure says exactly what to fix.
  return results.violations.map(
    (v) => `${where}: ${v.id} ${v.help} -> ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
}

for (const [device, viewport] of Object.entries(VIEWPORTS)) {
  for (const theme of ["dark", "light"] as const) {
    test(`sign-in and every tab pass axe (WCAG 2.2 AA): ${theme} theme, ${device}`, async ({ page }) => {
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

      // The detail drawer is a modal dialog: scanned open, then closed with Escape (focus returns).
      await page.getByRole("tab", { name: "Ecosystem" }).click();
      await page.getByRole("table").getByRole("button", { name: "Commitment #0" }).click();
      await expect(page.getByRole("dialog", { name: "Commitment #0" })).toBeVisible();
      await page.waitForTimeout(400);
      expect(await violations(page, "detail dialog")).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();

      // Nothing may scroll sideways on a phone: every control has to fit the screen.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
}
