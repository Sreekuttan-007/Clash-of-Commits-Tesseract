import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isDevSignedIn, setDevSignedIn } from "./devSession";
import { anvilWallet, devWalletControl } from "./devWallet";

const ALICE = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const BOB = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const OPTIONS = { rpcUrl: "http://anvil", chainId: 31337, accounts: [ALICE, BOB] } as const;

interface Provider {
  request: (args: { method: string; params?: unknown }) => Promise<unknown>;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener: (event: string, listener: (...args: unknown[]) => void) => void;
}

/** Builds the connector the way RainbowKit and wagmi do, with a recording emitter. */
function setup() {
  const emit = vi.fn();
  const wallet = anvilWallet(OPTIONS)();
  const create = wallet.createConnector({ rkDetails: wallet } as never);
  const connector = create({ emitter: { emit }, chains: [] } as never) as unknown as {
    id: string;
    connect: () => Promise<{ accounts: readonly string[]; chainId: number }>;
    disconnect: () => Promise<void>;
    isAuthorized: () => Promise<boolean>;
    getAccounts: () => Promise<readonly string[]>;
    getChainId: () => Promise<number>;
    getProvider: () => Promise<Provider>;
    onAccountsChanged: (accounts: string[]) => void;
    onDisconnect: () => void;
  };
  return { connector, emit, wallet };
}

/** A fake Anvil: answers JSON-RPC from a table, records what was sent. */
function fakeNode(answers: Record<string, unknown>) {
  const sent: { method: string; params: unknown[] }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      const { method, params } = JSON.parse(init.body) as { method: string; params: unknown[] };
      sent.push({ method, params });
      const answer = answers[method];
      return {
        json: async () =>
          answer instanceof Error ? { error: { message: answer.message, code: -32000 } } : { result: answer },
      };
    }),
  );
  return sent;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("the Anvil dev wallet", () => {
  it("presents itself to RainbowKit as an installed wallet", () => {
    const { wallet, connector } = setup();
    expect(wallet).toMatchObject({ id: "kascade-dev", installed: true });
    expect(connector.id).toBe("kascade-dev");
  });

  it("answers accounts and chain from memory, starting with the first account", async () => {
    const provider = await setup().connector.getProvider();
    await expect(provider.request({ method: "eth_accounts" })).resolves.toEqual([ALICE]);
    await expect(provider.request({ method: "eth_requestAccounts" })).resolves.toEqual([ALICE]);
    await expect(provider.request({ method: "eth_chainId" })).resolves.toBe("0x7a69");
    await expect(provider.request({ method: "wallet_switchEthereumChain" })).resolves.toBeNull();
  });

  it("pins every transaction's sender to the active persona, whatever the page asked for", async () => {
    const sent = fakeNode({ eth_sendTransaction: "0xhash" });
    const provider = await setup().connector.getProvider();
    devWalletControl.select(BOB);
    const hash = await provider.request({ method: "eth_sendTransaction", params: [{ from: ALICE, to: ALICE }] });
    expect(hash).toBe("0xhash");
    expect(sent[0]).toEqual({ method: "eth_sendTransaction", params: [{ from: BOB, to: ALICE }] });
  });

  it("forwards other calls to the node and rethrows node errors with their code", async () => {
    const sent = fakeNode({ eth_blockNumber: "0x10", eth_call: new Error("execution reverted") });
    const provider = await setup().connector.getProvider();
    await expect(provider.request({ method: "eth_blockNumber" })).resolves.toBe("0x10");
    await expect(provider.request({ method: "eth_call", params: [{}] })).rejects.toMatchObject({
      message: "execution reverted",
      code: -32000,
    });
    expect(sent.map((s) => s.method)).toEqual(["eth_blockNumber", "eth_call"]);
  });

  it("switches persona: the provider's listeners and wagmi both hear about it", async () => {
    const { connector, emit } = setup();
    const provider = await connector.getProvider();
    const heard = vi.fn();
    provider.on("accountsChanged", heard);
    devWalletControl.select(BOB);
    expect(heard).toHaveBeenCalledWith([BOB]);
    expect(emit).toHaveBeenCalledWith("change", { accounts: [BOB] });
    await expect(connector.getAccounts()).resolves.toEqual([BOB]);

    provider.removeListener("accountsChanged", heard);
    devWalletControl.select(ALICE);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("only reconnects a session the person started, and forgets it on sign-out", async () => {
    const { connector } = setup();
    await expect(connector.isAuthorized()).resolves.toBe(false);
    await expect(connector.connect()).resolves.toEqual({ accounts: [ALICE], chainId: 31337 });
    expect(isDevSignedIn()).toBe(true);
    await expect(connector.isAuthorized()).resolves.toBe(true);
    await connector.disconnect();
    expect(isDevSignedIn()).toBe(false);
    await expect(connector.getChainId()).resolves.toBe(31337);
  });

  it("checksums accounts it is told about and reports a disconnect", () => {
    const { connector, emit } = setup();
    connector.onAccountsChanged([BOB.toLowerCase()]);
    expect(emit).toHaveBeenCalledWith("change", { accounts: [BOB] });
    connector.onDisconnect();
    expect(emit).toHaveBeenCalledWith("disconnect");
  });

  it("treats blocked storage as signed out instead of throwing", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(isDevSignedIn()).toBe(false);
    spy.mockRestore();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => setDevSignedIn(true)).not.toThrow();
    vi.restoreAllMocks();
  });
});
