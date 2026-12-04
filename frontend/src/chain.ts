import { createPublicClient, createWalletClient, defineChain, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const env = import.meta.env;
const rpcUrl: string = env.VITE_RPC_URL ?? "http://127.0.0.1:8545";
export const relayerUrl: string = env.VITE_RELAYER_URL ?? "http://localhost:8787";

export const chain = defineChain({
  id: Number(env.VITE_CHAIN_ID ?? 31337),
  name: "local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [rpcUrl] } },
});

const files = import.meta.glob<Record<string, string>>("../../deployments/*.json", { eager: true, import: "default" });
const deployment = files[`../../deployments/${chain.id}.json`];

export const addresses = deployment && {
  registry: deployment.registry as Address,
  engine: deployment.engine as Address,
};

export const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });

/** Local-demo roles. Keys are Anvil's public test accounts, never real funds. */
export const roles = {
  contributor: env.VITE_CONTRIBUTOR_KEY,
  libA: env.VITE_LIB_A_KEY,
  projectB: env.VITE_PROJECT_B_KEY,
  projectC: env.VITE_PROJECT_C_KEY,
} as Record<string, Hex>;

export type Role = "contributor" | "libA" | "projectB" | "projectC";

export function walletFor(role: Role) {
  return createWalletClient({ account: privateKeyToAccount(roles[role]!), chain, transport: http(rpcUrl) });
}
