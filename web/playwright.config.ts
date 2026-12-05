import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke test of the demo flow. It needs the whole stack, so it starts `npm run dev` itself
 * (or reuses one that is already running). The seeded chain is consumed by the test, so
 * restart the stack before running it again.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
    colorScheme: "dark",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: "npm run dev",
    cwd: "..",
    url: "http://localhost:8787/healthz", // the relayer starts last, after deploy and seed
    reuseExistingServer: true,
    timeout: 240_000,
  },
});
