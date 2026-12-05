import { privateKeyToAccount } from "viem/accounts";
import { hashTypedData, type Address, type Hex } from "viem";
import type { UpstreamEvent } from "./events.js";

/** Must match the `EIP712(name, version)` arguments in contracts/src/EventAdapter.sol. */
const EIP712_NAME = "Kascade EventAdapter";
const EIP712_VERSION = "1";

/** Must match `UPSTREAM_EVENT_TYPEHASH` in contracts/src/EventAdapter.sol, field for field. */
const UPSTREAM_EVENT_TYPES = {
  UpstreamEvent: [
    { name: "eventId", type: "bytes32" },
    { name: "kind", type: "uint8" },
    { name: "repoId", type: "uint64" },
    { name: "commitSha", type: "bytes32" },
    { name: "severity", type: "uint8" },
    { name: "issuedAt", type: "uint64" },
    { name: "deadline", type: "uint64" },
  ],
} as const;

/** The EIP-712 domain the adapter contract verifies against. */
export interface SigningDomain {
  chainId: number;
  /** The EventAdapter. Binding the signature to it stops replay on other deployments. */
  verifyingContract: Address;
}

/** The EIP-712 typed data for `event`, as signed by the oracle. */
export function eventTypedData(event: UpstreamEvent, domain: SigningDomain) {
  return {
    domain: { name: EIP712_NAME, version: EIP712_VERSION, ...domain },
    types: UPSTREAM_EVENT_TYPES,
    primaryType: "UpstreamEvent",
    message: event,
  } as const;
}

/** The digest the contract recovers the signer from. */
export function eventDigest(event: UpstreamEvent, domain: SigningDomain): Hex {
  return hashTypedData(eventTypedData(event, domain));
}

/**
 * Signs events as the oracle. This is deliberately a separate object from the transaction
 * submitter: the key that signs never pays gas, and the key that pays gas cannot forge events.
 */
export interface EventSigner {
  readonly address: Address;
  sign(event: UpstreamEvent): Promise<Hex>;
}

/** Signs upstream events with the oracle key, as EIP-712 typed data. */
export function createOracleSigner(privateKey: Hex, domain: SigningDomain): EventSigner {
  const account = privateKeyToAccount(privateKey);
  return {
    address: account.address,
    sign: (event) => account.signTypedData(eventTypedData(event, domain)),
  };
}
