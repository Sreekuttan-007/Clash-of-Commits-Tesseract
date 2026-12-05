// @ts-check
// What every script that drives the local demo chain needs: the deployed contracts, a public
// client, a signer per Anvil persona, and helpers that send a transaction and wait for it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, createWalletClient, http } from "viem";
import { anvilAccount, root } from "../dev-env.mjs";

/** Commitment lifecycle, in the order of the `Status` enum in contracts/src/Types.sol. */
export const Status = Object.freeze({
  PendingApproval: 0,
  Open: 1,
  Triggered: 2,
  Submitted: 3,
  Paused: 4,
  Executed: 5,
  Refunded: 6,
  Drained: 7,
});

/** Anvil account index of each demo persona (see ROLES in dev-env.mjs). */
export const Persona = Object.freeze({ LIB_A: 3, PROJECT_B: 4, PROJECT_C: 5, CONTRIBUTOR: 6 });

/** How often to poll the chain while waiting for the relayer to land a transaction. */
const POLL_MS = 500;

/** @typedef {"engine" | "vault" | "approval" | "blast" | "registry"} ContractName */

/**
 * The ABI Foundry wrote for a contract. Run `npm run build` first.
 * @param {string} name
 * @returns {import("viem").Abi}
 */
function abiOf(name) {
  return JSON.parse(readFileSync(join(root, "contracts/out", `${name}.sol`, `${name}.json`), "utf8")).abi;
}

/**
 * The contracts of the deployment for `env.CHAIN_ID`, as viem contract configs.
 * @param {string} chainId
 * @returns {Record<ContractName, { address: import("viem").Address; abi: import("viem").Abi }>}
 */
function deployedContracts(chainId) {
  const deployment = JSON.parse(readFileSync(join(root, "deployments", `${chainId}.json`), "utf8"));
  return {
    engine: { address: deployment.engine, abi: abiOf("CommitmentEngine") },
    vault: { address: deployment.vault, abi: abiOf("EscrowVault") },
    approval: { address: deployment.maintainerApprovalCondition, abi: abiOf("MaintainerApprovalCondition") },
    blast: { address: deployment.blastRadius, abi: abiOf("BlastRadius") },
    registry: { address: deployment.registry, abi: abiOf("ProjectRegistry") },
  };
}

/**
 * Connects to the local chain described by `env` (see loadDevEnv).
 * @param {NodeJS.ProcessEnv} env
 */
export function connectDemo(env) {
  const chain = {
    id: Number(env.CHAIN_ID),
    name: "local",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [String(env.RPC_URL)] } },
  };
  const publicClient = createPublicClient({ chain, transport: http() });
  const contracts = deployedContracts(String(env.CHAIN_ID));

  /**
   * Reads a view function.
   * @param {ContractName} contract
   * @param {string} functionName
   * @param {readonly unknown[]} [args]
   * @returns {Promise<any>} decoded by viem from the ABI, which is only known at run time here
   */
  const read = (contract, functionName, args = []) =>
    publicClient.readContract({ ...contracts[contract], functionName, args });

  /**
   * Sends a transaction as an Anvil persona and throws if it reverts.
   * @param {number} persona Anvil account index
   * @param {ContractName} contract
   * @param {string} functionName
   * @param {readonly unknown[]} [args]
   */
  async function send(persona, contract, functionName, args = []) {
    const wallet = createWalletClient({ account: anvilAccount(persona), chain, transport: http() });
    const hash = await wallet.writeContract({ ...contracts[contract], functionName, args });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted`);
  }

  /**
   * The lifecycle status of a commitment (see Status).
   * @param {bigint} id
   * @returns {Promise<number>}
   */
  const statusOf = async (id) => (await read("engine", "getCommitment", [id])).status;

  return { publicClient, read, send, statusOf };
}

/**
 * Polls `predicate` until it holds, or throws after `timeoutMs`.
 * @param {string} description what is awaited, for the timeout message
 * @param {() => Promise<boolean>} predicate
 * @param {number} [timeoutMs]
 */
export async function waitFor(description, predicate, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(POLL_MS);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

/**
 * Resolves after `ms` milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
