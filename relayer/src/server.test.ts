import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import type { Server } from "node:http";
import type { Hex } from "viem";
import type { EventSubmitter } from "./chain.js";
import type { UpstreamEvent } from "./events.js";
import { signPayload } from "./hmac.js";
import { silentLogger } from "./logger.js";
import { createRelayerServer } from "./server.js";
import { buildCriticalRelease, sendSignedWebhook } from "./simulate.js";
import { createOracleSigner } from "./signer.js";
import { DeliveryStore } from "./store.js";
import { Worker } from "./worker.js";

const SECRET = "current-secret-0123456789";
const PREVIOUS = "previous-secret-0123456789";
const ORACLE_KEY: Hex = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";

let server: Server;
let baseUrl: string;
let store: DeliveryStore;
let accepted = 0;
const submitted: UpstreamEvent[] = [];

const submitter: EventSubmitter = {
  async submit(event) {
    submitted.push(event);
    return `0x${"ab".repeat(32)}`;
  },
};

before(async () => {
  store = new DeliveryStore();
  const worker = new Worker({
    store,
    resolver: { resolveTagCommit: async () => "0123456789abcdef0123456789abcdef01234567" },
    signer: createOracleSigner(ORACLE_KEY, {
      chainId: 31337,
      verifyingContract: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    }),
    submitter,
    log: silentLogger,
  });
  server = createRelayerServer({
    store,
    log: silentLogger,
    secrets: [SECRET, PREVIOUS],
    corsOrigin: "http://localhost:5173",
    onAccepted: () => {
      ++accepted;
      void worker.drain();
    },
    demo: { baseUrl: "" }, // filled in once the port is known
    maxBodyBytes: 4_096,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  store.close();
});

beforeEach(() => {
  accepted = 0;
  submitted.length = 0;
});

const webhookUrl = () => `${baseUrl}/webhooks/github`;
const release = (id = Date.now()) => buildCriticalRelease("acme/lib-a", id);

async function post(body: string, headers: Record<string, string>): Promise<Response> {
  return fetch(webhookUrl(), { method: "POST", body, headers });
}

describe("webhook receiver", () => {
  it("verifies, queues, answers 202 and relays in the background", async () => {
    const result = await sendSignedWebhook(webhookUrl(), SECRET, release(1));
    assert.equal(result.status, 202);
    assert.deepEqual(result.body, { accepted: true, duplicate: false, deliveryId: result.deliveryId });

    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(store.get(result.deliveryId)?.status, "done");
    assert.equal(submitted.length, 1);
    assert.equal(submitted[0]?.severity, 3);
  });

  it("rejects a missing signature header and queues nothing (fail closed)", async () => {
    const before = store.recent(100).length;
    const response = await post("{}", { "x-github-event": "release", "x-github-delivery": "no-sig" });
    assert.equal(response.status, 401);
    assert.equal(store.recent(100).length, before);
    assert.equal(accepted, 0);
  });

  it("rejects a tampered body", async () => {
    const raw = JSON.stringify(release(2).payload);
    const response = await post(raw.replace("published", "publishes"), {
      "x-github-event": "release",
      "x-github-delivery": "tampered",
      "x-hub-signature-256": signPayload(raw, SECRET),
    });
    assert.equal(response.status, 401);
    assert.equal(store.get("tampered"), undefined);
  });

  it("rejects a signature made with an unknown secret", async () => {
    const result = await sendSignedWebhook(webhookUrl(), "attacker-secret-0123456789", release(3));
    assert.equal(result.status, 401);
  });

  it("accepts the previous secret during rotation", async () => {
    const result = await sendSignedWebhook(webhookUrl(), PREVIOUS, release(4));
    assert.equal(result.status, 202);
  });

  it("de-duplicates redeliveries by delivery id", async () => {
    const first = await sendSignedWebhook(webhookUrl(), SECRET, release(5), "same-guid");
    const second = await sendSignedWebhook(webhookUrl(), SECRET, release(5), "same-guid");

    assert.equal(first.status, 202);
    assert.equal(second.status, 202, "GitHub still gets a success answer");
    assert.equal((second.body as { duplicate: boolean }).duplicate, true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(submitted.length, 1, "relayed once");
    assert.equal(accepted, 1);
  });

  it("requires the delivery and event headers", async () => {
    const raw = JSON.stringify(release(6).payload);
    const response = await post(raw, { "x-hub-signature-256": signPayload(raw, SECRET) });
    assert.equal(response.status, 400);
  });

  it("answers 202 for an event it will ignore, and does not relay it", async () => {
    const result = await sendSignedWebhook(webhookUrl(), SECRET, {
      eventName: "release",
      payload: { ...release(7).payload, action: "edited" },
    });
    assert.equal(result.status, 202);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(store.get(result.deliveryId)?.status, "ignored");
    assert.equal(submitted.length, 0);
  });

  it("rejects oversized bodies", async () => {
    const response = await post("x".repeat(10_000), { "x-github-event": "release", "x-github-delivery": "big" });
    assert.equal(response.status, 413);
  });
});

describe("other routes", () => {
  it("reports health and recent deliveries", async () => {
    assert.deepEqual(await (await fetch(`${baseUrl}/healthz`)).json(), { ok: true });
    const { deliveries, counts } = (await (await fetch(`${baseUrl}/deliveries`)).json()) as {
      deliveries: unknown[];
      counts: Record<string, number>;
    };
    assert.ok(Array.isArray(deliveries));
    assert.equal(typeof counts.done, "number");
  });

  it("answers 404 for unknown routes", async () => {
    assert.equal((await fetch(`${baseUrl}/nope`)).status, 404);
    assert.equal((await fetch(webhookUrl())).status, 404, "GET is not a webhook");
  });

  it("sets CORS headers for the web app", async () => {
    const response = await fetch(`${baseUrl}/healthz`);
    assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5173");
  });
});

describe("demo simulation", () => {
  it("sends a real HMAC-signed webhook to itself and relays it", async () => {
    const demoStore = new DeliveryStore();
    const relayed: UpstreamEvent[] = [];
    const worker = new Worker({
      store: demoStore,
      resolver: { resolveTagCommit: async () => "0123456789abcdef0123456789abcdef01234567" },
      signer: createOracleSigner(ORACLE_KEY, {
        chainId: 31337,
        verifyingContract: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
      }),
      submitter: { submit: async (event) => (relayed.push(event), `0x${"cd".repeat(32)}`) },
      log: silentLogger,
    });
    const demo = createRelayerServer({
      store: demoStore,
      log: silentLogger,
      secrets: [SECRET],
      corsOrigin: "*",
      onAccepted: () => void worker.drain(),
    });
    // Bind first to learn the port, then expose the simulate endpoint pointing at it.
    await new Promise<void>((resolve) => demo.listen(0, "127.0.0.1", resolve));
    const port = (demo.address() as AddressInfo).port;
    demo.close();
    const live = createRelayerServer({
      store: demoStore,
      log: silentLogger,
      secrets: [SECRET],
      corsOrigin: "*",
      onAccepted: () => void worker.drain(),
      demo: { baseUrl: `http://127.0.0.1:${port}` },
    });
    await new Promise<void>((resolve) => live.listen(port, "127.0.0.1", resolve));

    try {
      for (const kind of ["release", "advisory"]) {
        const response = await fetch(`http://127.0.0.1:${port}/dev/simulate`, {
          method: "POST",
          body: JSON.stringify({ kind, repo: "acme/lib-a" }),
        });
        assert.equal(response.status, 200, kind);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.deepEqual(relayed.map((e) => e.kind).sort(), [0, 1]);
      assert.ok(relayed.every((e) => e.severity === 3 && e.repoId === 1001n));
    } finally {
      live.close();
      demoStore.close();
    }
  });

  it("is not available unless demo mode is on", async () => {
    const plain = createRelayerServer({
      store,
      log: silentLogger,
      secrets: [SECRET],
      corsOrigin: "*",
      onAccepted: () => {},
    });
    await new Promise<void>((resolve) => plain.listen(0, "127.0.0.1", resolve));
    const { port } = plain.address() as AddressInfo;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/dev/simulate`, { method: "POST", body: "{}" });
      assert.equal(response.status, 404);
    } finally {
      plain.close();
    }
  });

  it("rejects unknown repositories and kinds", async () => {
    const response = await fetch(`${baseUrl}/dev/simulate`, {
      method: "POST",
      body: JSON.stringify({ kind: "release", repo: "evil/repo" }),
    });
    assert.equal(response.status, 400);
  });
});
