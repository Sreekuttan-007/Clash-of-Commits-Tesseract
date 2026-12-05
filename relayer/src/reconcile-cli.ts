// Usage: npm run reconcile -w relayer -- --repo owner/name --hook 123456 [--hours 72] [--dry-run]
// Needs GITHUB_TOKEN with the "repository webhooks: read and write" permission.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { jsonLogger } from "./logger.js";
import { reconcileDeliveries } from "./reconcile.js";

const envFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { values } = parseArgs({
  options: {
    repo: { type: "string" },
    hook: { type: "string" },
    hours: { type: "string", default: "72" },
    "dry-run": { type: "boolean", default: false },
  },
});

const token = process.env.GITHUB_TOKEN;
if (!token || !values.repo || !values.hook) {
  console.error(
    "Usage: reconcile --repo owner/name --hook <webhook id> [--hours 72] [--dry-run]  (needs GITHUB_TOKEN)",
  );
  process.exit(2);
}

const result = await reconcileDeliveries({
  repo: values.repo,
  hookId: Number(values.hook),
  token,
  since: new Date(Date.now() - Number(values.hours) * 3_600_000),
  dryRun: values["dry-run"],
  log: jsonLogger,
});
console.log(`checked ${result.checked} deliveries, redelivered ${result.redelivered.length}`);
