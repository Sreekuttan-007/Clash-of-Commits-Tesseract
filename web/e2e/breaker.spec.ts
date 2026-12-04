import { expect, test, type Page } from "@playwright/test";

// The circuit breaker needs a freshly seeded chain whose grants have not yet been paid, so this
// scenario is separate from the main demo flow and only runs when asked:
//   E2E_SCENARIO=breaker npx playwright test breaker
test.skip(process.env.E2E_SCENARIO !== "breaker", "run with E2E_SCENARIO=breaker on a fresh stack");

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
};

async function actAs(page: Page, persona: string) {
  const value = await page.locator("#persona option", { hasText: persona }).getAttribute("value");
  await page.locator("#persona").selectOption(value as string);
}

const row = (page: Page, name: RegExp) => page.getByRole("row", { name });

test("a security advisory pauses grants, funds a patch bounty, and resumes them", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with demo wallet" }).click();
  await expect(row(page, /Commitment #3/)).toContainText("Armed");

  await page.getByRole("button", { name: "Publish security advisory" }).click();
  await expect(row(page, /Commitment #4/)).toContainText("Triggered", { timeout: 30_000 });
  await expect(row(page, /Commitment #2/)).toContainText("Paused");
  await expect(row(page, /Commitment #3/)).toContainText("Paused");
  await expect(page.getByText(/paused by the CVE circuit breaker/).first()).toBeVisible();
  await shot(page, "06-circuit-breaker");

  await actAs(page, "Contributor");
  await page.getByRole("tab", { name: "Bounty board" }).click();
  await page.getByLabel("Pull request URL for commitment 4").fill("https://github.com/acme/lib-a/pull/99");
  await page.getByRole("button", { name: "Submit PR" }).click();

  await actAs(page, "lib-a maintainer"); // the patched upstream's maintainer approves
  await page.getByRole("article", { name: "Bounty 4" }).getByRole("button", { name: "Approve" }).click();

  await page.getByRole("tab", { name: "Ecosystem" }).click();
  await expect(row(page, /Commitment #4/)).toContainText("Paid out", { timeout: 30_000 });
  await expect(row(page, /Commitment #2/)).toContainText("Drained");
  await expect(row(page, /Commitment #3/)).toContainText("Armed");
  await shot(page, "07-resumed");
});
