import { createConnector } from "wagmi";
import { isDevSignedIn, setDevSignedIn } from "./devSession";
import type { Wallet } from "@rainbow-me/rainbowkit";
import { getAddress, numberToHex, zeroAddress, type Address, type EIP1193RequestFn } from "viem";

/**
 * A development wallet backed by Anvil's unlocked accounts. It speaks EIP-1193 to the node
 * directly (Anvil signs for any of its own accounts), so the demo needs no browser extension
 * and no private key in the browser. A real wallet such as MetaMask is offered next to it.
 */
interface DevWalletOptions {
  rpcUrl: string;
  chainId: number;
  accounts: readonly Address[];
}

type Listener = (...args: unknown[]) => void;

/** Lets UI outside React-Query reach the connector, e.g. the account switcher. */
export const devWalletControl = {
  select: (_address: Address): void => {
    // replaced by the connector once it is set up
  },
};

type Rpc = (method: string, params?: unknown[]) => Promise<unknown>;

/** A JSON-RPC client for the node; node errors are rethrown with their `code` and `data`. */
function createRpc(rpcUrl: string): Rpc {
  let nextId = 1;
  return async (method, params = []) => {
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    });
    const body = (await response.json()) as {
      result?: unknown;
      error?: { message: string; code: number; data?: unknown };
    };
    if (body.error)
      throw Object.assign(new Error(body.error.message), { code: body.error.code, data: body.error.data });
    return body.result;
  };
}

/** The minimal EIP-1193 event surface wagmi needs: `on`, `removeListener` and an emitter. */
function createEvents() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    on: (event: string, listener: Listener) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
    },
    removeListener: (event: string, listener: Listener) => listeners.get(event)?.delete(listener),
    emit: (event: string, ...args: unknown[]) => listeners.get(event)?.forEach((listener) => listener(...args)),
  };
}

function createProvider(options: DevWalletOptions, initial: Address) {
  let active = initial;
  const events = createEvents();
  const rpc = createRpc(options.rpcUrl);

  const request = (async ({ method, params }: { method: string; params?: unknown }) => {
    switch (method) {
      case "eth_accounts":
      case "eth_requestAccounts":
        return [active];
      case "eth_chainId":
        return numberToHex(options.chainId);
      case "wallet_switchEthereumChain":
        return null;
      case "eth_sendTransaction": {
        // Anvil signs on behalf of its unlocked accounts; pin the sender to the active one.
        const [tx] = params as [Record<string, unknown>];
        return rpc(method, [{ ...tx, from: active }]);
      }
      default:
        return rpc(method, (params as unknown[]) ?? []);
    }
  }) as EIP1193RequestFn;

  return {
    request,
    on: events.on,
    removeListener: events.removeListener,
    get active() {
      return active;
    },
    select(address: Address) {
      active = address;
      events.emit("accountsChanged", [address]);
    },
  };
}

function devWalletConnector(options: DevWalletOptions) {
  return createConnector((config) => {
    // deployment.json always lists the personas; an empty list leaves the wallet on the zero address.
    const first = options.accounts[0] ?? zeroAddress;
    const provider = createProvider(options, first);

    devWalletControl.select = (address) => {
      provider.select(address);
      config.emitter.emit("change", { accounts: [address] });
    };

    return {
      id: "kascade-dev",
      name: "Anvil dev wallet",
      type: "kascade-dev",
      setup: () => Promise.resolve(),
      // The connector interface is async; this wallet answers from memory, so every method resolves at once.
      connect() {
        setDevSignedIn(true);
        // wagmi types the result on a generic (accounts with or without capabilities); this wallet
        // never reports capabilities, which TypeScript cannot narrow, hence the cast.
        return Promise.resolve({ accounts: [provider.active], chainId: options.chainId } as never);
      },
      disconnect() {
        // Remember the sign-out, so a page reload does not quietly sign the demo wallet back in.
        setDevSignedIn(false);
        return Promise.resolve();
      },
      getAccounts: () => Promise.resolve([provider.active]),
      getChainId: () => Promise.resolve(options.chainId),
      getProvider: () => Promise.resolve(provider),
      // Only reconnect a session the person started; never sign a first-time visitor in silently.
      isAuthorized: () => Promise.resolve(isDevSignedIn()),
      onAccountsChanged(accounts: string[]) {
        config.emitter.emit("change", { accounts: accounts.map((a) => getAddress(a)) });
      },
      onChainChanged() {
        // a single fixed chain: nothing to do
      },
      onDisconnect() {
        config.emitter.emit("disconnect");
      },
    };
  });
}

/** The dev wallet as a RainbowKit wallet, so it appears in the connect dialog. */
export const anvilWallet = (options: DevWalletOptions) => (): Wallet => ({
  id: "kascade-dev",
  name: "Anvil dev wallet",
  iconUrl: "/favicon.svg",
  iconBackground: "#0a0f1f",
  installed: true,
  createConnector: (walletDetails) =>
    createConnector((config) => ({ ...devWalletConnector(options)(config), ...walletDetails })),
});
