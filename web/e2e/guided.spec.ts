import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./signIn";

// The guided demo, end to end in a real browser: every step is run from its Run button, so this
// is exactly what a presenter does. It resets first and last, so it leaves the chain freshly
// seeded whatever ran before it.

const row = (page: Page, name: RegExp) => page.getByRole("row", { name });
const guide = (page: Page) => page.getByRole("region", { name: "Guided demo" });

async function runCurrentStep(page: Page) {
  await guide(page)
    .getByRole("button", { name: /^(Done, next step|Play the dry run|Send the|Run as|Withdraw as)/ })
    .click();
}

async function resetDemo(page: Page) {
  await guide(page).getByRole("button", { name: "Reset demo" }).click();
  await guide(page).getByRole("button", { name: "Click again to reset the demo" }).click();
  await expect(row(page, /Commitment #0/)).toContainText("Armed", { timeout: 30_000 });
}

/** Runs the current step and waits until the guide moves past it (the chain confirmed it). */
async function step(page: Page, title: string, check?: () => Promise<void>) {
  const current = guide(page).locator('[aria-current="step"]');
  await expect(current).toContainText(title);
  await runCurrentStep(page);
  await expect(current).not.toContainText(title, { timeout: 45_000 });
  await check?.();
}

test("the guided demo runs both tracks end to end, with a reset in between", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);
  await expect(guide(page)).toBeVisible();
  await resetDemo(page);

  // Release cascade.
  await step(page, "Meet the ecosystem");
  await step(page, "Dry-run the blast radius", () => expect(page.getByText("Dry run, nothing is sent")).toBeVisible());
  await step(page, "lib-a ships a breaking release", () =>
    expect(row(page, /Commitment #0/)).toContainText("Triggered"),
  );
  await step(page, "A contributor fixes project-b");
  await step(page, "project-b approves", async () => {
    await expect(row(page, /Commitment #0/)).toContainText("Paid out");
    await expect(row(page, /Commitment #2/)).toContainText("Paid out");
    await expect(row(page, /Commitment #1/)).toContainText("Triggered");
  });
  await step(page, "The contributor fixes project-c too");
  await step(page, "project-c approves", () => expect(row(page, /Commitment #3/)).toContainText("Paid out"));
  await runCurrentStep(page); // withdraw
  await expect(guide(page).getByText("Track complete")).toBeVisible({ timeout: 45_000 });

  // Security advisory, from a freshly seeded chain.
  await guide(page).getByRole("button", { name: "Security advisory" }).click();
  await expect(guide(page).getByText("Reset the demo first")).toBeVisible();
  await resetDemo(page);
  await step(page, "A security advisory hits lib-a", async () => {
    await expect(row(page, /Commitment #4/)).toContainText("Triggered");
    await expect(row(page, /Commitment #3/)).toContainText("Paused");
  });
  await step(page, "A contributor submits the patch");
  await runCurrentStep(page); // lib-a approves
  await expect(guide(page).getByText("Track complete")).toBeVisible({ timeout: 45_000 });
  await expect(row(page, /Commitment #4/)).toContainText("Paid out");

  await resetDemo(page);
});
