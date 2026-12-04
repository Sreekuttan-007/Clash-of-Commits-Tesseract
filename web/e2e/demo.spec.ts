import { expect, test, type Page } from "@playwright/test";

// Set SHOT_DIR to also save a screenshot at each step (useful for the README).
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
};

async function actAs(page: Page, persona: string) {
  const value = await page.locator("#persona option", { hasText: persona }).getAttribute("value");
  await page.locator("#persona").selectOption(value as string);
}

const row = (page: Page, name: RegExp) => page.getByRole("row", { name });

test("the demo flow: release, claim, approve, cascade, withdraw", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with demo wallet" }).click();

  // 1. The ecosystem graph: one upstream library and two dependents.
  await expect(page.getByRole("heading", { name: "Kascade" })).toBeVisible();
  const table = page.getByRole("table", { name: /projects, their dependencies/i });
  await expect(table).toContainText("acme/lib-a");
  await expect(table).toContainText("depends on lib-a");
  await expect(row(page, /Commitment #0/)).toContainText("Armed");
  await shot(page, "01-graph");

  // Blast radius: what a critical release would do, before anyone triggers it.
  await expect(page.getByText("1.65 ETH")).toBeVisible();

  // 2-4. A critical release is published; the relayer verifies, signs and relays it.
  await page.getByRole("button", { name: "Publish critical release of lib-a" }).click();
  await expect(row(page, /Commitment #0/)).toContainText("Triggered", { timeout: 30_000 });
  await expect(page.getByText(/Verified Critical release/).first()).toBeVisible();
  await shot(page, "02-triggered");

  // 5. A contributor submits the migration PR.
  await actAs(page, "Contributor");
  await page.getByRole("tab", { name: "Bounty board" }).click();
  await page.getByLabel("Pull request URL for commitment 0").fill("https://github.com/acme/project-b/pull/7");
  await page.getByRole("button", { name: "Submit PR" }).click();
  await expect(page.getByRole("article", { name: "Bounty 0" })).toContainText("Fix submitted");
  await shot(page, "03-bounty-board");

  // 6. A maintainer of another project cannot approve; project-b's maintainer can.
  await actAs(page, "lib-a maintainer");
  await expect(page.getByRole("article", { name: "Bounty 0" }).getByRole("button", { name: "Approve" })).toHaveCount(0);
  await actAs(page, "project-b maintainer");
  await page.getByRole("article", { name: "Bounty 0" }).getByRole("button", { name: "Approve" }).click();

  // 7 + 8. Escrow is released and the dependent commitments react in the same transaction.
  await page.getByRole("tab", { name: "Ecosystem" }).click();
  await expect(row(page, /Commitment #0/)).toContainText("Paid out", { timeout: 30_000 });
  await expect(row(page, /Commitment #1/)).toContainText("Triggered");
  await expect(row(page, /Commitment #2/)).toContainText("Paid out");
  await shot(page, "04-cascade");

  // The contributor pulls the payment.
  await actAs(page, "Contributor");
  await page.getByRole("tab", { name: "Bounty board" }).click();
  await expect(page.getByText("1 ETH").first()).toBeVisible();
  await page.getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByText("Withdraw: confirmed").or(page.getByTestId("tx-live-region").filter({ hasText: "confirmed" }))).toBeAttached();
  await shot(page, "05-withdrawn");
});
