import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadConfig } from "./config.js";

const ORACLE = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";
const SUBMITTER = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const ADAPTER = "0x5FbDB2315678afecb367f032d93F642f64180aa3";

const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
  GITHUB_WEBHOOK_SECRET: "a-sufficiently-long-secret",
  ORACLE_PRIVATE_KEY: ORACLE,
  SUBMITTER_PRIVATE_KEY: SUBMITTER,
  ADAPTER_ADDRESS: ADAPTER,
  ...extra,
});

describe("loadConfig", () => {
  it("loads a valid configuration with sensible defaults", () => {
    const config = loadConfig(env(), "/nowhere");
    assert.equal(config.chainId, 31337);
    assert.equal(config.port, 8787);
    assert.equal(config.adapter, ADAPTER);
    assert.deepEqual(config.webhookSecrets, ["a-sufficiently-long-secret"]);
    assert.equal(config.demoMode, false, "demo mode is opt-in");
  });

  it("reads the adapter address from the deployment file", () => {
    const dir = mkdtempSync(join(tmpdir(), "kascade-deploy-"));
    try {
      writeFileSync(join(dir, "31337.json"), JSON.stringify({ adapter: ADAPTER }));
      const { ADAPTER_ADDRESS: _skipped, ...rest } = env();
      assert.equal(loadConfig(rest, dir).adapter, ADAPTER);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps the previous secret for rotation", () => {
    const config = loadConfig(env({ GITHUB_WEBHOOK_SECRET_PREVIOUS: "the-previous-secret-value" }), "/nowhere");
    assert.equal(config.webhookSecrets.length, 2);
  });

  it("refuses to use the same key to sign events and to pay gas", () => {
    assert.throws(() => loadConfig(env({ SUBMITTER_PRIVATE_KEY: ORACLE }), "/nowhere"), /must differ/);
  });

  it("refuses weak secrets, malformed keys and missing settings", () => {
    assert.throws(() => loadConfig(env({ GITHUB_WEBHOOK_SECRET: "short" }), "/nowhere"), /at least 16/);
    assert.throws(() => loadConfig(env({ ORACLE_PRIVATE_KEY: "0x1234" }), "/nowhere"), /32-byte/);
    assert.throws(() => loadConfig(env({ ADAPTER_ADDRESS: "not-an-address" }), "/nowhere"), /valid address/);
    const { GITHUB_WEBHOOK_SECRET: _gone, ...rest } = env();
    assert.throws(() => loadConfig(rest, "/nowhere"), /GITHUB_WEBHOOK_SECRET/);
    assert.throws(() => loadConfig(env({ RELAYER_PORT: "-3" }), "/nowhere"), /positive integer/);
  });

  it("explains how to deploy when there is no deployment file", () => {
    const { ADAPTER_ADDRESS: _skipped, ...rest } = env();
    assert.throws(() => loadConfig(rest, "/nowhere"), /npm run deploy/);
  });
});
