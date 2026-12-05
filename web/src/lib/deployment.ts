import type { Address } from "viem";
import { DeploymentSchema } from "./schemas";

/** A named local account the demo can act as. */
export interface DemoAccount {
  label: string;
  address: Address;
  project?: string;
}

/** What `npm run dev` publishes at /deployment.json: where the contracts and the relayer are. */
export interface Deployment {
  chainId: number;
  deployBlock: number;
  rpcUrl: string;
  relayerUrl: string;
  /** True on a local demo: shows the control panel and the Anvil wallet. */
  demoMode: boolean;
  /** Optional block explorer base URL, e.g. https://sepolia.etherscan.io */
  explorerUrl?: string;
  accounts: DemoAccount[];
  registry: Address;
  vault: Address;
  trampoline: Address;
  adapter: Address;
  engine: Address;
  releaseSeverityCondition: Address;
  maintainerApprovalCondition: Address;
  blastRadius: Address;
}

/** Fetches and validates `deployment.json`, written by the dev stack after it deploys the contracts. */
export async function loadDeployment(): Promise<Deployment> {
  const response = await fetch("/deployment.json", { cache: "no-store" });
  if (!response.ok) throw new Error("No deployment found. Run `npm run dev` to deploy the contracts.");
  const parsed = DeploymentSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error(
      `deployment.json is invalid (${parsed.error.issues[0]?.path.join(".") ?? "?"}). Restart \`npm run dev\` to rewrite it.`,
    );
  }
  return parsed.data;
}
