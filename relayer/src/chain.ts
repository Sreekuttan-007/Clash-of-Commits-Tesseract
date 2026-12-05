import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { UpstreamEvent } from "./events.js";
import { eventAdapterAbi } from "./generated/abis.js";

/** How a failed submission should be treated by the queue. */
export type SubmitFailure = "duplicate" | "permanent" | "transient";

export class SubmitError extends Error {
  constructor(
    message: string,
    readonly failure: SubmitFailure,
  ) {
    super(message);
    this.name = "SubmitError";
  }
}

export interface EventSubmitter {
  /** Sends the signed event to the EventAdapter and resolves with the transaction hash. */
  submit(event: UpstreamEvent, signature: Hex): Promise<Hex>;
}

/**
 * Contract reverts that retrying cannot fix. `DeadlineExpired` is absent on purpose: the
 * worker signs a fresh event on every attempt, so a retry gets a new deadline.
 */
const PERMANENT_REVERTS = new Set(["UnknownRepository", "InvalidEvent", "UnauthorizedSigner"]);

/** Maps a failed transaction to a queue decision, reading the contract's custom error name. */
export function classifySubmitError(error: unknown): SubmitError {
  const message = error instanceof Error ? (error.message.split("\n")[0] ?? "submission failed") : "submission failed";
  if (error instanceof BaseError) {
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      const name = reverted.data?.errorName ?? reverted.reason ?? "reverted";
      if (name === "EventAlreadyProcessed") return new SubmitError("event already processed on-chain", "duplicate");
      if (PERMANENT_REVERTS.has(name)) return new SubmitError(`contract rejected the event: ${name}`, "permanent");
      return new SubmitError(`contract reverted: ${name}`, "transient");
    }
  }
  return new SubmitError(message, "transient");
}

export interface ChainOptions {
  rpcUrl: string;
  chainId: number;
  adapter: Address;
  /** Pays gas. Holds no oracle role, so it cannot sign events. */
  submitterKey: Hex;
}

/** Submits events with viem. Simulates first so reverts surface as readable custom errors. */
export function createViemSubmitter(options: ChainOptions): EventSubmitter {
  const chain = defineChain({
    id: options.chainId,
    name: `chain-${options.chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [options.rpcUrl] } },
  });
  const account = privateKeyToAccount(options.submitterKey);
  const publicClient = createPublicClient({ chain, transport: http(options.rpcUrl) });
  const walletClient = createWalletClient({ account, chain, transport: http(options.rpcUrl) });

  return {
    async submit(event, signature) {
      try {
        const { request } = await publicClient.simulateContract({
          account,
          address: options.adapter,
          abi: eventAdapterAbi,
          functionName: "submitEvent",
          args: [event, signature],
        });
        const hash = await walletClient.writeContract(request);
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new SubmitError("transaction reverted on-chain", "transient");
        return hash;
      } catch (error) {
        throw error instanceof SubmitError ? error : classifySubmitError(error);
      }
    },
  };
}
