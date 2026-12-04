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
import { eventAdapterAbi } from "./generated/abis.js";
import type { UpstreamEvent } from "./github.js";

export interface OracleOptions {
  rpcUrl: string;
  chainId: number;
  adapter: Address;
  oraclePrivateKey: Hex;
  relayerPrivateKey: Hex;
}

export interface RelayResult {
  txHash: Hex;
  blockNumber: bigint;
}

/** Thrown when the adapter rejects an event; `reason` is the Solidity custom error name. */
export class RelayRejectedError extends Error {
  constructor(readonly reason: string) {
    super(`EventAdapter rejected the event: ${reason}`);
  }
}

/** EIP-712 types; must match EventAdapter.UPSTREAM_EVENT_TYPEHASH. */
const types = {
  UpstreamEvent: [
    { name: "eventId", type: "bytes32" },
    { name: "upstreamId", type: "bytes32" },
    { name: "kind", type: "uint8" },
    { name: "issuedAt", type: "uint64" },
  ],
} as const;

/**
 * Signs upstream events with the oracle key and submits them with a separate
 * gas-paying relayer key. Holding the relayer key alone cannot forge events.
 */
export function createOracle(options: OracleOptions) {
  const chain = defineChain({
    id: options.chainId,
    name: `chain-${options.chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [options.rpcUrl] } },
  });
  const oracle = privateKeyToAccount(options.oraclePrivateKey);
  const relayer = privateKeyToAccount(options.relayerPrivateKey);
  const publicClient = createPublicClient({ chain, transport: http(options.rpcUrl) });
  const walletClient = createWalletClient({ account: relayer, chain, transport: http(options.rpcUrl) });

  const domain = {
    name: "ChainOfConsequences.EventAdapter",
    version: "1",
    chainId: options.chainId,
    verifyingContract: options.adapter,
  } as const;

  function sign(event: UpstreamEvent): Promise<Hex> {
    return oracle.signTypedData({ domain, types, primaryType: "UpstreamEvent", message: event });
  }

  async function relay(event: UpstreamEvent): Promise<RelayResult> {
    const signature = await sign(event);
    try {
      // Simulate first so a rejection surfaces as a named error without spending gas.
      const { request } = await publicClient.simulateContract({
        account: relayer,
        address: options.adapter,
        abi: eventAdapterAbi,
        functionName: "relay",
        args: [event, signature],
      });
      const txHash = await walletClient.writeContract(request);
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
      return { txHash, blockNumber: receipt.blockNumber };
    } catch (error) {
      throw toRelayError(error);
    }
  }

  return { oracleAddress: oracle.address, relayerAddress: relayer.address, sign, relay };
}

function toRelayError(error: unknown): unknown {
  if (error instanceof BaseError) {
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      return new RelayRejectedError(revert.data?.errorName ?? revert.shortMessage);
    }
  }
  return error;
}
