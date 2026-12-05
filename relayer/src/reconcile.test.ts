import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { silentLogger } from "./logger.js";
import { reconcileDeliveries } from "./reconcile.js";

const NOW = new Date("2026-12-04T12:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

interface Attempt {
  id: number;
  guid: string;
  delivered_at: string;
  status_code: number;
  event: string;
}

function fakeGitHub(deliveries: Attempt[]) {
  const requests: { method: string; url: string }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    requests.push({ method: init?.method ?? "GET", url });
    if ((init?.method ?? "GET") === "GET") return new Response(JSON.stringify(deliveries), { status: 200 });
    return new Response("{}", { status: 202 });
  }) as typeof fetch;
  return { fetchFn, requests };
}

const options = (fetchFn: typeof fetch, extra: object = {}) => ({
  repo: "acme/lib-a",
  hookId: 42,
  token: "ghp_test",
  since: new Date(NOW.getTime() - 72 * 3_600_000),
  fetchFn,
  baseUrl: "https://api.test",
  log: silentLogger,
  ...extra,
});

describe("reconcileDeliveries", () => {
  it("redelivers deliveries whose every attempt failed", async () => {
    const { fetchFn, requests } = fakeGitHub([
      { id: 11, guid: "g-failed", delivered_at: hoursAgo(2), status_code: 502, event: "release" },
      { id: 12, guid: "g-ok", delivered_at: hoursAgo(1), status_code: 202, event: "release" },
      { id: 13, guid: "g-down", delivered_at: hoursAgo(1), status_code: 0, event: "release" },
    ]);

    const result = await reconcileDeliveries(options(fetchFn));

    assert.equal(result.checked, 3);
    assert.deepEqual(result.redelivered.sort(), ["g-down", "g-failed"]);
    const posts = requests.filter((r) => r.method === "POST").map((r) => r.url);
    assert.deepEqual(posts.sort(), [
      "https://api.test/repos/acme/lib-a/hooks/42/deliveries/11/attempts",
      "https://api.test/repos/acme/lib-a/hooks/42/deliveries/13/attempts",
    ]);
  });

  it("does nothing for a delivery that failed once and then succeeded on redelivery", async () => {
    const { fetchFn, requests } = fakeGitHub([
      { id: 21, guid: "g", delivered_at: hoursAgo(5), status_code: 500, event: "release" },
      { id: 22, guid: "g", delivered_at: hoursAgo(4), status_code: 202, event: "release" },
    ]);
    const result = await reconcileDeliveries(options(fetchFn));
    assert.deepEqual(result.redelivered, []);
    assert.equal(requests.filter((r) => r.method === "POST").length, 0);
  });

  it("redelivers the newest failed attempt once per delivery", async () => {
    const { fetchFn, requests } = fakeGitHub([
      { id: 31, guid: "g", delivered_at: hoursAgo(6), status_code: 500, event: "release" },
      { id: 32, guid: "g", delivered_at: hoursAgo(5), status_code: 500, event: "release" },
    ]);
    await reconcileDeliveries(options(fetchFn));
    assert.deepEqual(
      requests.filter((r) => r.method === "POST").map((r) => r.url.split("/").at(-2)),
      ["32"],
    );
  });

  it("ignores deliveries older than the window", async () => {
    const { fetchFn } = fakeGitHub([
      { id: 41, guid: "old", delivered_at: hoursAgo(200), status_code: 500, event: "release" },
    ]);
    const result = await reconcileDeliveries(options(fetchFn));
    assert.deepEqual(result, { checked: 0, redelivered: [] });
  });

  it("changes nothing in a dry run", async () => {
    const { fetchFn, requests } = fakeGitHub([
      { id: 51, guid: "g", delivered_at: hoursAgo(1), status_code: 500, event: "release" },
    ]);
    const result = await reconcileDeliveries(options(fetchFn, { dryRun: true }));
    assert.deepEqual(result.redelivered, ["g"]);
    assert.equal(requests.filter((r) => r.method === "POST").length, 0);
  });

  it("authenticates with the token and fails loudly when listing fails", async () => {
    let authorization = "";
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      authorization = (init?.headers as Record<string, string>).authorization ?? "";
      return new Response("nope", { status: 403 });
    }) as typeof fetch;
    await assert.rejects(reconcileDeliveries(options(fetchFn)), /HTTP 403/);
    assert.equal(authorization, "Bearer ghp_test");
  });
});
