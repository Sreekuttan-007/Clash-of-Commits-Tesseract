/**
 * One-click demo reset for a local Anvil chain. In demo mode the relayer takes a chain snapshot
 * when it starts, right after the deploy and seed scripts ran. `reset()` rolls the chain back to
 * it and takes a fresh one (Anvil consumes a snapshot when reverting to it), so the same demo
 * can be rehearsed any number of times without restarting `npm run dev`.
 */

export interface ChainReset {
  reset(): Promise<void>;
}

/** Thrown when the node does not support snapshots (anything other than a local dev chain). */
export class ResetUnavailable extends Error {}

type Rpc = (method: string, params?: unknown[]) => Promise<unknown>;

function jsonRpc(rpcUrl: string, fetchImpl: typeof fetch): Rpc {
  let id = 1;
  return async (method, params = []) => {
    const response = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }),
    });
    const body = (await response.json()) as { result?: unknown; error?: { message: string } };
    if (body.error) throw new ResetUnavailable(body.error.message);
    return body.result;
  };
}

/** Takes the starting snapshot. Resolves to undefined when the chain cannot snapshot. */
export async function createChainReset(
  rpcUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ChainReset | undefined> {
  const rpc = jsonRpc(rpcUrl, fetchImpl);
  let snapshot: unknown;
  try {
    snapshot = await rpc("evm_snapshot");
  } catch {
    return undefined;
  }

  // Resets run one after another, never interleaved.
  let queue: Promise<void> = Promise.resolve();
  return {
    reset() {
      queue = queue
        .catch(() => undefined)
        .then(async () => {
          const reverted = await rpc("evm_revert", [snapshot]);
          if (reverted !== true) throw new ResetUnavailable("the chain refused to revert to the demo snapshot");
          snapshot = await rpc("evm_snapshot");
        });
      return queue;
    },
  };
}
