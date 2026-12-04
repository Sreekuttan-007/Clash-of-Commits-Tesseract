// Sends a signed GitHub `release.published` webhook to the relayer, exactly as GitHub would.
// Usage: npm run simulate -- [--repo acme/lib-a] [--tag v2.0.0] [--notes "[critical] ..."]
import { parseArgs } from "node:util";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildReleasePayload, signGitHubPayload } from "./github.js";

const envFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { values } = parseArgs({
  options: {
    repo: { type: "string", default: "acme/lib-a" },
    tag: { type: "string", default: "v2.0.0" },
    notes: { type: "string", default: "[critical] Removes the deprecated v1 API." },
    url: { type: "string", default: `http://localhost:${process.env.RELAYER_PORT ?? 8787}/webhooks/github` },
  },
});

const secret = process.env.GITHUB_WEBHOOK_SECRET;
if (!secret) throw new Error("GITHUB_WEBHOOK_SECRET is not set. Copy .env.example to .env.");

const body = JSON.stringify(buildReleasePayload({ repo: values.repo, tag: values.tag, notes: values.notes }));
const response = await fetch(values.url, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-github-event": "release",
    "x-hub-signature-256": signGitHubPayload(body, secret),
  },
  body,
});

console.log(response.status, JSON.stringify(await response.json(), null, 2));
process.exitCode = response.ok ? 0 : 1;
