import { encodeAbiParameters, getAddress, parseEther, type Address, type Hex } from "viem";
import {
  ActionKind,
  type EventKind,
  type Project,
  type Severity,
  TriggerKind,
  ZERO_ADDRESS,
} from "./domain";

/** Mirrors `CreateParams` in contracts/src/Types.sol. */
export interface CreateParams {
  projectId: Hex;
  trigger: TriggerKind;
  source: Hex;
  condition: Address;
  config: Hex;
  action: ActionKind;
  payee: Hex;
  beneficiary: Address;
  hook: Address;
  expiry: number;
  reward: bigint;
}

export interface BuilderForm {
  ownerId: string;
  trigger: TriggerKind;
  upstreamId: string;
  parentId: string;
  eventKind: EventKind;
  minSeverity: Severity;
  action: ActionKind;
  amount: string;
  reward: string;
  payeeId: string;
  /** yyyy-mm-dd */
  expiryDate: string;
}

export type BuildResult = { ok: true; params: CreateParams; value: bigint } | { ok: false; problem: string };

const ZERO_BYTES32: Hex = `0x${"00".repeat(32)}`;

function parseAmount(text: string): bigint | undefined {
  if (!/^\d*\.?\d+$|^\d+\.$/.test(text.trim())) return undefined;
  try {
    const wei = parseEther(text.trim());
    return wei > 0n ? wei : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Turns the form into the contract call, or says what is wrong. Pure, so it can be tested
 * without a wallet. Mirrors the contract's own checks so users hear about mistakes before
 * signing, but the contract remains the authority.
 */
export function buildCreateParams(
  form: BuilderForm,
  projects: readonly Project[],
  conditionAddress: Address,
  nowSeconds = Math.floor(Date.now() / 1000),
): BuildResult {
  const owner = projects.find((p) => p.id === form.ownerId);
  if (!owner) return { ok: false, problem: "Choose the project that makes this commitment." };

  const expiry = Math.floor(new Date(`${form.expiryDate}T23:59:59Z`).getTime() / 1000);
  if (!Number.isFinite(expiry) || expiry <= nowSeconds) return { ok: false, problem: "Pick an expiry date in the future." };

  const isPatch = form.action === ActionKind.PatchBounty;
  if (isPatch && (form.trigger !== TriggerKind.UpstreamEvent || form.eventKind !== 1)) {
    return { ok: false, problem: "A patch bounty must be triggered by an upstream security advisory." };
  }

  const reward = isPatch ? parseAmount(form.reward) : 0n;
  const ownFunding = form.amount.trim();
  const value = isPatch && (ownFunding === "" || Number(ownFunding) === 0) ? 0n : parseAmount(form.amount);
  if (reward === undefined) return { ok: false, problem: "Enter a patch reward greater than zero." };
  if (value === undefined) return { ok: false, problem: "Enter an escrow amount greater than zero (in ETH)." };
  if (isPatch && value > (reward ?? 0n)) return { ok: false, problem: "The escrow cannot exceed the patch reward." };

  let payee = ZERO_BYTES32;
  let beneficiary: Address = ZERO_ADDRESS;
  if (form.action === ActionKind.Grant) {
    const payeeProject = projects.find((p) => p.id === form.payeeId);
    if (!payeeProject?.maintainers[0]) return { ok: false, problem: "Choose the project this grant funds." };
    payee = payeeProject.id;
    beneficiary = getAddress(payeeProject.maintainers[0]);
  }

  const common = { projectId: owner.id as Hex, action: form.action, payee, beneficiary, hook: ZERO_ADDRESS, expiry, reward: reward ?? 0n };

  if (form.trigger === TriggerKind.CommitmentExecuted) {
    if (form.parentId === "") return { ok: false, problem: "Choose the commitment to follow." };
    const parent = BigInt(form.parentId);
    return {
      ok: true,
      value,
      params: {
        ...common,
        trigger: TriggerKind.CommitmentExecuted,
        source: `0x${parent.toString(16).padStart(64, "0")}`,
        condition: ZERO_ADDRESS,
        config: "0x",
      },
    };
  }

  const upstream = projects.find((p) => p.id === form.upstreamId);
  if (!upstream) return { ok: false, problem: "Choose the upstream project to watch." };
  return {
    ok: true,
    value,
    params: {
      ...common,
      trigger: TriggerKind.UpstreamEvent,
      source: upstream.id as Hex,
      condition: conditionAddress,
      config: encodeAbiParameters([{ type: "uint8" }, { type: "uint8" }], [form.eventKind, form.minSeverity]),
    },
  };
}
