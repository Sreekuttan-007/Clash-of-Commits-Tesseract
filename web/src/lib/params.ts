import { encodeAbiParameters, getAddress, parseEther, type Address, type Hex } from "viem";
import { ActionKind, EventKind, type Project, type Severity, TriggerKind, ZERO_ADDRESS, ZERO_BYTES32 } from "./domain";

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

/** The builder's form state, as typed (strings until validated). */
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

type BuildResult = { ok: true; params: CreateParams; value: bigint } | { ok: false; problem: string };

/** A validation failure: the message is shown to the person filling in the form. */
interface Problem {
  ok: false;
  problem: string;
}
const problem = (text: string): Problem => ({ ok: false, problem: text });
const isProblem = (value: unknown): value is Problem =>
  typeof value === "object" && value !== null && (value as { ok?: unknown }).ok === false;

/** A commitment stays valid until the very end of its expiry day, in UTC. */
const END_OF_DAY_UTC = "T23:59:59Z";
/** A bytes32 is 64 hex characters. */
const BYTES32_HEX_LENGTH = 64;
const AMOUNT_PATTERN = /^\d*\.?\d+$|^\d+\.$/;

/** A positive ETH amount in wei, or undefined when the text is not one. */
function parseAmount(text: string): bigint | undefined {
  if (!AMOUNT_PATTERN.test(text.trim())) return undefined;
  try {
    const wei = parseEther(text.trim());
    return wei > 0n ? wei : undefined;
  } catch {
    return undefined;
  }
}

function expiryOf(form: BuilderForm, nowSeconds: number): number | Problem {
  const expiry = Math.floor(new Date(`${form.expiryDate}${END_OF_DAY_UTC}`).getTime() / 1000);
  return Number.isFinite(expiry) && expiry > nowSeconds ? expiry : problem("Pick an expiry date in the future.");
}

/** A patch bounty only makes sense as the answer to an upstream security advisory. */
function patchTriggerProblem(form: BuilderForm): Problem | undefined {
  const advisoryTriggered = form.trigger === TriggerKind.UpstreamEvent && form.eventKind === EventKind.Advisory;
  return form.action === ActionKind.PatchBounty && !advisoryTriggered
    ? problem("A patch bounty must be triggered by an upstream security advisory.")
    : undefined;
}

/** A patch bounty's own escrow left blank or zero: it is filled by paused grants instead. */
const hasNoOwnFunding = (amount: string) => amount.trim() === "" || Number(amount.trim()) === 0;

/**
 * The escrow (`value`) and, for a patch bounty, the reward target. A patch bounty may start with
 * no escrow of its own (it is filled by paused grants), but never with more than its reward.
 */
function amountsOf(form: BuilderForm): { reward: bigint; value: bigint } | Problem {
  const isPatch = form.action === ActionKind.PatchBounty;
  const reward = isPatch ? parseAmount(form.reward) : 0n;
  const value = isPatch && hasNoOwnFunding(form.amount) ? 0n : parseAmount(form.amount);
  if (reward === undefined) return problem("Enter a patch reward greater than zero.");
  if (value === undefined) return problem("Enter an escrow amount greater than zero (in ETH).");
  if (isPatch && value > reward) return problem("The escrow cannot exceed the patch reward.");
  return { reward, value };
}

/** Who a grant pays: the funded project and its first maintainer. Other actions pay no one up front. */
function recipientOf(form: BuilderForm, projects: readonly Project[]): { payee: Hex; beneficiary: Address } | Problem {
  if (form.action !== ActionKind.Grant) return { payee: ZERO_BYTES32, beneficiary: ZERO_ADDRESS };
  const payeeProject = projects.find((p) => p.id === form.payeeId);
  const maintainer = payeeProject?.maintainers[0];
  if (!payeeProject || !maintainer) return problem("Choose the project this grant funds.");
  return { payee: payeeProject.id, beneficiary: getAddress(maintainer) };
}

type TriggerFields = Pick<CreateParams, "trigger" | "source" | "condition" | "config">;

/** What fires the commitment: another commitment's payout, or a verified upstream event. */
function triggerOf(
  form: BuilderForm,
  projects: readonly Project[],
  conditionAddress: Address,
): TriggerFields | Problem {
  if (form.trigger === TriggerKind.CommitmentExecuted) {
    if (form.parentId === "") return problem("Choose the commitment to follow.");
    const parent = BigInt(form.parentId);
    return {
      trigger: TriggerKind.CommitmentExecuted,
      source: `0x${parent.toString(16).padStart(BYTES32_HEX_LENGTH, "0")}`,
      condition: ZERO_ADDRESS,
      config: "0x",
    };
  }
  const upstream = projects.find((p) => p.id === form.upstreamId);
  if (!upstream) return problem("Choose the upstream project to watch.");
  return {
    trigger: TriggerKind.UpstreamEvent,
    source: upstream.id,
    condition: conditionAddress,
    config: encodeAbiParameters([{ type: "uint8" }, { type: "uint8" }], [form.eventKind, form.minSeverity]),
  };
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
  if (!owner) return problem("Choose the project that makes this commitment.");

  const expiry = expiryOf(form, nowSeconds);
  if (isProblem(expiry)) return expiry;
  const patchProblem = patchTriggerProblem(form);
  if (patchProblem) return patchProblem;
  const amounts = amountsOf(form);
  if (isProblem(amounts)) return amounts;
  const recipient = recipientOf(form, projects);
  if (isProblem(recipient)) return recipient;
  const trigger = triggerOf(form, projects, conditionAddress);
  if (isProblem(trigger)) return trigger;

  return {
    ok: true,
    value: amounts.value,
    params: {
      projectId: owner.id,
      action: form.action,
      hook: ZERO_ADDRESS,
      expiry,
      reward: amounts.reward,
      ...recipient,
      ...trigger,
    },
  };
}
