import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { silentLogger } from "./logger.js";
import { createRelayerServer, type ServerOptions } from "./server.js";
import { DeliveryStore } from "./store.js";

async function serve(demo: ServerOptions["demo"]) {
  const store = new DeliveryStore();
  const server: Server = createRelayerServer({
    store,
    log: silentLogger,
    secrets: ["current-secret-0123456789"],
    corsOrigin: "*",
    onAccepted: () => undefined,
    demo,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/dev/reset`;
  return { store, server, url };
}

describe("POST /dev/reset", () => {
  it("does not exist outside demo mode", async () => {
    const { server, url, store } = await serve(undefined);
    try {
      assert.equal((await fetch(url, { method: "POST" })).status, 404);
    } finally {
      server.close();
      store.close();
    }
  });

  it("explains when the chain cannot snapshot", async () => {
    const { server, url, store } = await serve({ baseUrl: "http://x" });
    try {
      assert.equal((await fetch(url, { method: "POST" })).status, 501);
    } finally {
      server.close();
      store.close();
    }
  });

  it("resets the chain and empties the delivery queue", async () => {
    let resets = 0;
    const { server, url, store } = await serve({ baseUrl: "http://x", reset: async () => void resets++ });
    store.enqueue("d1", "release", "{}", 1);
    try {
      const response = await fetch(url, { method: "POST" });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ok: true });
      assert.equal(resets, 1);
      assert.equal(store.recent(10).length, 0);
    } finally {
      server.close();
      store.close();
    }
  });
});
