import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ResetUnavailable, createChainReset } from "./demoReset.js";

/** A fake Anvil: numbered snapshots, revert consumes the snapshot it returns to. */
function fakeAnvil(options: { snapshots?: boolean } = {}) {
  const calls: string[] = [];
  let next = 1;
  const live = new Set<string>();
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const { method, params, id } = JSON.parse(init.body as string) as { method: string; params: string[]; id: number };
    calls.push(method);
    if (options.snapshots === false) return Response.json({ id, error: { message: "method not found" } });
    if (method === "evm_snapshot") {
      const snap = `0x${(next++).toString(16)}`;
      live.add(snap);
      return Response.json({ id, result: snap });
    }
    const ok = live.delete(params[0]!);
    return Response.json({ id, result: ok });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe("createChainReset", () => {
  it("snapshots at start, then reverts and re-snapshots on every reset", async () => {
    const { calls, fetchImpl } = fakeAnvil();
    const chain = await createChainReset("http://anvil", fetchImpl);
    assert.ok(chain);
    await chain.reset();
    await chain.reset();
    assert.deepEqual(calls, ["evm_snapshot", "evm_revert", "evm_snapshot", "evm_revert", "evm_snapshot"]);
  });

  it("runs overlapping resets one after another", async () => {
    const { calls, fetchImpl } = fakeAnvil();
    const chain = (await createChainReset("http://anvil", fetchImpl))!;
    await Promise.all([chain.reset(), chain.reset()]);
    assert.equal(calls.filter((m) => m === "evm_revert").length, 2);
  });

  it("is unavailable on a chain without snapshots", async () => {
    const { fetchImpl } = fakeAnvil({ snapshots: false });
    assert.equal(await createChainReset("http://mainnet", fetchImpl), undefined);
  });

  it("reports a refused revert", async () => {
    let first = true;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const { method, id } = JSON.parse(init.body as string) as { method: string; id: number };
      if (method === "evm_snapshot" && first) {
        first = false;
        return Response.json({ id, result: "0x1" });
      }
      return Response.json({ id, result: false });
    }) as unknown as typeof fetch;
    const chain = (await createChainReset("http://anvil", fetchImpl))!;
    await assert.rejects(chain.reset(), ResetUnavailable);
  });
});
