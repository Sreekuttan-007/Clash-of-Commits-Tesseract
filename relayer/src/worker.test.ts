import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { recoverTypedDataAddress, type Hex } from "viem";
import { SubmitError, classifySubmitError, type EventSubmitter } from "./chain.js";
import { Severity, type UpstreamEvent } from "./events.js";
import type { TagResolver } from "./githubApi.js";
import { silentLogger } from "./logger.js";
import { buildAdvisory, buildCriticalRelease } from "./simulate.js";
import { createOracleSigner, eventTypedData } from "./signer.js";
import { DeliveryStore } from "./store.js";
import { Worker } from "./worker.js";

const ORACLE_KEY: Hex = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";
const domain = { chainId: 31337, verifyingContract: "0x5FbDB2315678afecb367f032d93F642f64180aa3" } as const;
const SHA = "0123456789abcdef0123456789abcdef01234567";

class FakeSubmitter implements EventSubmitter {
  submitted: { event: UpstreamEvent; signature: Hex }[] = [];
  failures: SubmitError[] = [];
  async submit(event: UpstreamEvent, signature: Hex): Promise<Hex> {
    const failure = this.failures.shift();
    if (failure) throw failure;
    this.submitted.push({ event, signature });
    return `0x${String(this.submitted.length).padStart(64, "0")}`;
  }
}

let store: DeliveryStore;
let submitter: FakeSubmitter;
let resolved: { repo: string; tag: string }[];
let clock: number;
let worker: Worker;

const resolver: TagResolver = {
  async resolveTagCommit(repo, tag) {
    resolved.push({ repo, tag });
    return SHA;
  },
};

beforeEach(() => {
  store = new DeliveryStore();
  submitter = new FakeSubmitter();
  resolved = [];
  clock = 1_700_000_000_000;
  worker = new Worker({
    store,
    resolver,
    signer: createOracleSigner(ORACLE_KEY, domain),
    submitter,
    log: silentLogger,
    now: () => clock,
    eventTtlSeconds: 600,
    maxAttempts: 3,
    retryDelayMs: () => 1_000,
  });
});

const enqueue = (id: string, webhook: { eventName: string; payload: unknown }) =>
  store.enqueue(id, webhook.eventName, JSON.stringify(webhook.payload), clock);

describe("worker", () => {
  it("resolves the tag, signs a release event and submits it", async () => {
    enqueue("d1", buildCriticalRelease("acme/lib-a", 777));
    assert.equal(await worker.drain(), 1);

    const [{ event, signature }] = submitter.submitted as [(typeof submitter.submitted)[number]];
    assert.deepEqual(resolved, [{ repo: "acme/lib-a", tag: "v" + ((777 % 90) + 2) + ".0.0" }]);
    assert.equal(event.repoId, 1001n);
    assert.equal(event.severity, Severity.Critical);
    assert.equal(event.commitSha, `0x${SHA}${"00".repeat(12)}`, "the SHA comes from the API, not the payload");
    assert.equal(event.issuedAt, 1_700_000_000n);
    assert.equal(event.deadline, 1_700_000_600n);

    const recovered = await recoverTypedDataAddress({ ...eventTypedData(event, domain), signature });
    assert.equal(recovered, createOracleSigner(ORACLE_KEY, domain).address, "EIP-712 signature recovers the oracle");
    assert.equal(store.get("d1")?.status, "done");
    assert.match(store.get("d1")?.txHash ?? "", /^0x0+1$/);
  });

  it("attests when the release happened, not when it was processed", async () => {
    // Delivered an hour late, e.g. after a relayer outage and a reconcile redelivery.
    const publishedAt = new Date(clock - 3_600_000);
    enqueue("late", buildCriticalRelease("acme/lib-a", 4, publishedAt));
    await worker.drain();

    const { event } = submitter.submitted[0]!;
    assert.equal(event.issuedAt, BigInt(Math.floor(publishedAt.getTime() / 1000)));
    assert.equal(event.deadline, BigInt(Math.floor(clock / 1000) + 600), "but the deadline runs from signing time");
  });

  it("never attests a time in the future", async () => {
    enqueue("future", buildCriticalRelease("acme/lib-a", 5, new Date(clock + 3_600_000)));
    await worker.drain();
    assert.equal(submitter.submitted[0]?.event.issuedAt, BigInt(Math.floor(clock / 1000)));
  });

  it("submits advisories without resolving a tag", async () => {
    enqueue("d1", buildAdvisory("acme/lib-a", 9));
    await worker.drain();
    assert.equal(resolved.length, 0);
    assert.equal(submitter.submitted[0]?.event.kind, 1);
    assert.equal(submitter.submitted[0]?.event.commitSha, `0x${"00".repeat(32)}`);
  });

  it("ignores deliveries that must not move money", async () => {
    const draft = buildCriticalRelease("acme/lib-a", 1);
    (draft.payload.release as { draft: boolean }).draft = true;
    enqueue("draft", draft);
    enqueue("edited", {
      eventName: "release",
      payload: { ...buildCriticalRelease("acme/lib-a", 2).payload, action: "edited" },
    });
    store.enqueue("junk", "release", "not json", clock);
    await worker.drain();

    assert.equal(submitter.submitted.length, 0);
    assert.equal(store.countByStatus().ignored, 3);
  });

  it("retries transient failures with a fresh signature, then succeeds", async () => {
    enqueue("d1", buildCriticalRelease("acme/lib-a", 3));
    submitter.failures.push(new SubmitError("rpc unavailable", "transient"));

    await worker.drain();
    assert.equal(store.get("d1")?.status, "pending");
    assert.equal(submitter.submitted.length, 0);

    assert.equal(await worker.drain(), 0, "not due yet");
    clock += 1_001;
    await worker.drain();
    assert.equal(store.get("d1")?.status, "done");
    assert.equal(submitter.submitted[0]?.event.issuedAt, BigInt(Math.floor(clock / 1000)), "re-signed at retry time");
  });

  it("gives up after the maximum number of attempts", async () => {
    enqueue("d1", buildCriticalRelease("acme/lib-a", 3));
    for (let i = 0; i < 3; ++i) {
      submitter.failures.push(new SubmitError("still down", "transient"));
      clock += 1_001;
      await worker.drain();
    }
    assert.equal(store.get("d1")?.status, "failed");
    assert.equal(store.get("d1")?.attempts, 3);
  });

  it("does not retry permanent contract rejections", async () => {
    enqueue("d1", buildCriticalRelease("acme/lib-a", 3));
    submitter.failures.push(new SubmitError("contract rejected the event: UnknownRepository", "permanent"));
    await worker.drain();
    assert.equal(store.get("d1")?.status, "failed");
    assert.equal(store.get("d1")?.attempts, 1);
  });

  it("treats an event the contract already consumed as done", async () => {
    enqueue("d1", buildCriticalRelease("acme/lib-a", 3));
    submitter.failures.push(new SubmitError("event already processed on-chain", "duplicate"));
    await worker.drain();
    assert.equal(store.get("d1")?.status, "done");
    assert.equal(store.get("d1")?.txHash, null);
  });

  it("processes deliveries in arrival order", async () => {
    enqueue("first", buildCriticalRelease("acme/lib-a", 10));
    enqueue("second", buildAdvisory("acme/lib-a", 11));
    await worker.drain();
    assert.deepEqual(
      submitter.submitted.map((s) => s.event.kind),
      [0, 1],
    );
  });
});

describe("classifySubmitError", () => {
  it("treats unknown errors as transient", () => {
    assert.equal(classifySubmitError(new Error("fetch failed")).failure, "transient");
    assert.equal(classifySubmitError("boom").failure, "transient");
  });
});
