import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { InvalidFacts, MAX_FACTS_LENGTH, type Explainer } from "./explain.js";
import { silentLogger } from "./logger.js";
import { createRateLimiter } from "./rateLimit.js";
import { createRelayerServer } from "./server.js";
import { DeliveryStore } from "./store.js";

const store = new DeliveryStore();

async function serve(explain: Explainer | undefined, options: { corsOrigin?: string; capacity?: number } = {}) {
  const server: Server = createRelayerServer({
    store,
    log: silentLogger,
    secrets: ["current-secret-0123456789"],
    corsOrigin: options.corsOrigin ?? "http://localhost:5173",
    onAccepted: () => {},
    explain,
    explainLimiter: createRateLimiter({ capacity: options.capacity ?? 100, windowMs: 60_000 }),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/explain`;
  const post = (body: string, headers: Record<string, string> = {}) => fetch(url, { method: "POST", body, headers });
  return { server, url, post };
}

const echo: Explainer = async (facts) => {
  if (!facts.trim()) throw new InvalidFacts("facts must be 1-2000 characters");
  return `explained: ${facts}`;
};

describe("POST /explain", () => {
  let ctx: Awaited<ReturnType<typeof serve>>;
  before(async () => {
    ctx = await serve(echo);
  });
  after(() => {
    ctx.server.close();
  });

  it("returns the explanation", async () => {
    const response = await ctx.post(JSON.stringify({ facts: "Project lib-a." }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: "explained: Project lib-a." });
  });

  it("sends defensive security headers", async () => {
    const response = await ctx.post(JSON.stringify({ facts: "x" }));
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("cache-control"), "no-store");
  });

  it("answers the CORS preflight", async () => {
    const response = await fetch(ctx.url, { method: "OPTIONS" });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5173");
  });

  it("rejects bad input with a clear status", async () => {
    assert.equal((await ctx.post("not json")).status, 400);
    assert.equal((await ctx.post(JSON.stringify({ facts: 42 }))).status, 400);
    assert.equal((await ctx.post(JSON.stringify({ facts: "   " }))).status, 400);
    const big = await ctx.post(JSON.stringify({ facts: "x".repeat(MAX_FACTS_LENGTH * 4) }));
    assert.equal(big.status, 413);
    assert.deepEqual(await big.json(), { error: "body too large" });
  });

  it("refuses browsers on other sites", async () => {
    const response = await ctx.post(JSON.stringify({ facts: "x" }), { origin: "https://evil.example" });
    assert.equal(response.status, 403);
  });
});

describe("POST /explain limits and failures", () => {
  it("says 503 when no model key is configured", async () => {
    const { server, post } = await serve(undefined);
    try {
      assert.equal((await post(JSON.stringify({ facts: "x" }))).status, 503);
    } finally {
      server.close();
    }
  });

  it("rate-limits each client", async () => {
    const { server, post } = await serve(echo, { capacity: 2 });
    try {
      const statuses = [];
      for (let i = 0; i < 3; i++) statuses.push((await post(JSON.stringify({ facts: `x${i}` }))).status);
      assert.deepEqual(statuses, [200, 200, 429]);
    } finally {
      server.close();
    }
  });

  it("says 502 when the model fails", async () => {
    const { server, post } = await serve(async () => {
      throw new Error("Groq responded 500");
    });
    try {
      assert.equal((await post(JSON.stringify({ facts: "x" }))).status, 502);
    } finally {
      server.close();
      store.close();
    }
  });
});
