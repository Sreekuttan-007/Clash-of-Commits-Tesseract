import { BaseError, ContractFunctionRevertedError, decodeErrorResult, type Hex } from "viem";
import {
  blastRadiusAbi,
  commitmentEngineAbi,
  escrowVaultAbi,
  eventAdapterAbi,
  maintainerApprovalConditionAbi,
  projectRegistryAbi,
} from "@/generated/abis";

const ERROR_ABIS = [
  commitmentEngineAbi,
  maintainerApprovalConditionAbi,
  escrowVaultAbi,
  projectRegistryAbi,
  eventAdapterAbi,
  blastRadiusAbi,
] as const;

/** Plain-English text for each custom error a user can plausibly hit. */
const MESSAGES: Record<string, string> = {
  NotMaintainer: "Only a maintainer of that project can do this. Switch to the right account.",
  NotAuthorizedApprover: "Only a maintainer of the approving project can approve this fix.",
  SelfApproval: "You cannot approve your own fix. Another maintainer has to.",
  NotAwaitingApproval: "There is no submitted fix waiting for approval on this commitment.",
  NotGatekeeper: "Only the upstream maintainer (or the parent commitment's owner) can approve this subscription.",
  NotADependency: "That project does not depend on the chosen upstream.",
  NotFunder: "Only the account that funded this commitment can do that.",
  NotExpired: "This commitment has not expired yet, so it cannot be refunded.",
  CommitmentExpired: "This commitment has expired.",
  InvalidStatus: "This commitment is not in the right state for that action.",
  InvalidAmount: "Enter an amount greater than zero.",
  InvalidExpiry: "The expiry must be in the future.",
  InvalidAction: "Those THEN details are not valid for this action.",
  InvalidConfig: "The IF condition is malformed.",
  InvalidPrRef: "Paste the pull request URL first.",
  TooManySubscribers: "That source already has the maximum number of active subscribers.",
  ParentFinalised: "The commitment you want to follow has already finished.",
  UnknownCommitment: "That commitment does not exist.",
  ConditionNotAllowed: "That condition plugin is not on the allow-list.",
  NotExecutable: "This commitment cannot run right now.",
  NothingToWithdraw: "Nothing to withdraw for this account.",
  TransferFailed: "The transfer failed. Is the recipient able to receive ETH?",
  UserRejectedRequestError: "Request cancelled in the wallet.",
};

function messageFor(name: string): string {
  return MESSAGES[name] ?? `The contract rejected this: ${name}.`;
}

/** Turns anything a failed transaction can throw into one readable sentence. */
export function explainError(error: unknown): string {
  if (error instanceof BaseError) {
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError && reverted.data?.errorName) {
      return messageFor(reverted.data.errorName);
    }
    const rejected = error.walk((e) => (e as { name?: string }).name === "UserRejectedRequestError");
    if (rejected) return MESSAGES.UserRejectedRequestError as string;
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : "Something went wrong.";
}

/** Decodes raw revert data against every contract ABI. Used for readable simulation failures. */
export function decodeRevert(data: Hex): string | undefined {
  for (const abi of ERROR_ABIS) {
    try {
      return messageFor(decodeErrorResult({ abi, data }).errorName);
    } catch {
      // try the next ABI
    }
  }
  return undefined;
}
