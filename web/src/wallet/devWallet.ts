import { createConnector } from "wagmi";
import type { Wallet } from "@rainbow-me/rainbowkit";
import { getAddress, numberToHex, type Address, type EIP1193RequestFn } from "viem";

/**
 * A development wallet backed by Anvil's unlocked accounts. It speaks EIP-1193 to the node
 * directly (Anvil signs for any of its own accounts), so the demo needs no browser extension
 * and no private key in the browser. A real wallet such as MetaMask is offered next to it.
 */
export interface DevWalletOptions {
  rpcUrl: string;
  chainId: number;
  accounts: readonly Address[];
}

type Listener = (...args: unknown[]) => void;

/** Lets UI outside React-Query reach the connector, e.g. the account switcher. */
export const devWalletControl = {
  select: (_address: Address): void => {},
};

function createProvider(options: DevWalletOptions, initial: Address) {
  let active = initial;
  const listeners = new Map<string, Set<Listener>>();
  let nextId = 1;

  const rpc = async (method: string, params: unknown[] = []): Promise<unknown> => {
    const response = await fetch(options.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    });
    const body = (await response.json()) as { result?: unknown; error?: { message: string; code: number; data?: unknown } };
    if (body.error) throw Object.assign(new Error(body.error.message), { code: body.error.code, data: body.error.data });
    return body.result;
  };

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
    on: (event: string, listener: Listener) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
    },
    removeListener: (event: string, listener: Listener) => listeners.get(event)?.delete(listener),
    get active() {
      return active;
    },
    select(address: Address) {
      active = address;
      listeners.get("accountsChanged")?.forEach((listener) => listener([address]));
    },
  };
}

export function devWalletConnector(options: DevWalletOptions) {
  return createConnector((config) => {
    const first = options.accounts[0] as Address;
    const provider = createProvider(options, first);

    devWalletControl.select = (address) => {
      provider.select(address);
      config.emitter.emit("change", { accounts: [address] });
    };

    return {
      id: "kascade-dev",
      name: "Anvil dev wallet",
      type: "kascade-dev",
      async setup() {},
      async connect() {
        setSignedOut(false);
        return { accounts: [provider.active], chainId: options.chainId } as never;
      },
      async disconnect() {
        // Remember a sign-out, so a page reload does not quietly sign the demo wallet back in.
        setSignedOut(true);
      },
      async getAccounts() {
        return [provider.active];
      },
      async getChainId() {
        return options.chainId;
      },
      async getProvider() {
        return provider;
      },
      async isAuthorized() {
        return !signedOut();
      },
      onAccountsChanged(accounts: string[]) {
        config.emitter.emit("change", { accounts: accounts.map((a) => getAddress(a)) });
      },
      onChainChanged() {},
      onDisconnect() {
        config.emitter.emit("disconnect");
      },
    };
  });
}

const SIGNED_OUT_KEY = "kascade:dev-signed-out";

function signedOut(): boolean {
  try {
    return localStorage.getItem(SIGNED_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

function setSignedOut(value: boolean): void {
  try {
    if (value) localStorage.setItem(SIGNED_OUT_KEY, "1");
    else localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // storage blocked: sign-out lasts for this page only
  }
}

/** The dev wallet as a RainbowKit wallet, so it appears in the connect dialog. */
export const anvilWallet =
  (options: DevWalletOptions) =>
  (): Wallet => ({
    id: "kascade-dev",
    name: "Anvil dev wallet",
    iconUrl: "/favicon.svg",
    iconBackground: "#0a0f1f",
    installed: true,
    createConnector: (walletDetails) =>
      createConnector((config) => ({ ...devWalletConnector(options)(config), ...walletDetails })),
  });
