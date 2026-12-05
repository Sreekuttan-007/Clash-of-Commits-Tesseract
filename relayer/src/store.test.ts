import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { DeliveryStore } from "./store.js";

let store: DeliveryStore;
beforeEach(() => {
  store = new DeliveryStore();
});
afterEach(() => store.close());

describe("DeliveryStore", () => {
  it("queues a delivery once: the delivery id is unique", () => {
    assert.equal(store.enqueue("guid-1", "release", "{}", 1_000), true);
    assert.equal(store.enqueue("guid-1", "release", '{"changed":true}', 2_000), false);
    assert.equal(store.recent(10).length, 1);
    assert.equal(store.get("guid-1")?.payload, "{}", "the first payload is kept");
  });

  it("hands out the oldest due delivery exactly once", () => {
    store.enqueue("a", "release", "{}", 1_000);
    store.enqueue("b", "release", "{}", 1_001);

    const first = store.claimNext(2_000);
    const second = store.claimNext(2_000);
    assert.equal(first?.deliveryId, "a");
    assert.equal(second?.deliveryId, "b");
    assert.equal(store.claimNext(2_000), undefined, "nothing left, and nothing handed out twice");
    assert.equal(first?.attempts, 1);
  });

  it("does not hand out deliveries scheduled for later", () => {
    store.enqueue("a", "release", "{}", 1_000);
    const claimed = store.claimNext(1_000);
    assert.ok(claimed);
    store.markRetry(claimed.id, "rpc down", 10_000, 1_500);

    assert.equal(store.claimNext(5_000), undefined);
    const again = store.claimNext(10_000);
    assert.equal(again?.deliveryId, "a");
    assert.equal(again?.attempts, 2);
    assert.equal(again?.detail, "rpc down");
  });

  it("records outcomes", () => {
    for (const id of ["done", "ignored", "failed"]) store.enqueue(id, "release", "{}", 1);
    const rows = [store.claimNext(1), store.claimNext(1), store.claimNext(1)];
    store.markDone(rows[0]!.id, "0xabc", null, 2);
    store.markIgnored(rows[1]!.id, "draft release", 2);
    store.markFailed(rows[2]!.id, "bad", 2);

    assert.deepEqual(store.countByStatus(), { pending: 0, processing: 0, done: 1, ignored: 1, failed: 1 });
    assert.equal(store.get("done")?.txHash, "0xabc");
    assert.equal(store.get("ignored")?.detail, "draft release");
  });

  it("requeues deliveries interrupted by a crash", () => {
    store.enqueue("a", "release", "{}", 1);
    store.claimNext(1); // worker dies here
    assert.equal(store.recoverInterrupted(2), 1);
    assert.equal(store.claimNext(2)?.deliveryId, "a");
  });

  it("survives a restart when backed by a file", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const dir = mkdtempSync(path.join(tmpdir(), "kascade-store-"));
    try {
      const first = new DeliveryStore(path.join(dir, "q.sqlite"));
      first.enqueue("durable", "release", "{}", 1);
      first.close();

      const second = new DeliveryStore(path.join(dir, "q.sqlite"));
      assert.equal(second.enqueue("durable", "release", "{}", 2), false, "still de-duplicated after restart");
      assert.equal(second.get("durable")?.status, "pending");
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
