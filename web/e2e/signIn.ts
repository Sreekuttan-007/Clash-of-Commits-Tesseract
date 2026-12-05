import { expect, type Page } from "@playwright/test";

/**
 * Signs in with the demo wallet and waits for the app. The sign-in page plays a short animation
 * before entering, so this waits for the app's tools panel rather than a fixed time.
 */
export async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with demo wallet" }).click();
  await expect(page.getByRole("complementary", { name: "Tools" })).toBeVisible({ timeout: 30_000 });
}
