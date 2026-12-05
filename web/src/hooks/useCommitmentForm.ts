import { useMemo, useState } from "react";
import type { Address } from "viem";
import {
  ActionKind,
  EventKind,
  Severity,
  TriggerKind,
  isLive,
  shortName,
  type Commitment,
  type Project,
} from "@/lib/domain";
import { buildCreateParams, type BuilderForm } from "@/lib/params";
import { buildSentence } from "@/lib/sentence";

const DAY_MS = 86_400_000;
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Commitments default to a 30-day life; the earliest allowed expiry is tomorrow. */
export const defaultExpiry = () => isoDate(Date.now() + 30 * DAY_MS);
export const minExpiry = () => isoDate(Date.now() + DAY_MS);

/** Starting values: a 1 ETH migration bounty on a Major release, or a 0.12 ETH patch reward. */
const DEFAULT_ESCROW_ETH = "1";
const DEFAULT_PATCH_REWARD_ETH = "0.12";

interface FormInputs {
  projects: readonly Project[];
  commitments: readonly Commitment[];
  maintainedProjects: readonly Project[];
  dependenciesOf: (projectId: string) => readonly Project[];
  conditionAddress: Address;
}

/** The chosen id if it is still among the options, else the first option (or "" when there is none). */
const keepOrFirst = (chosen: string, options: readonly Project[]) =>
  options.some((p) => p.id === chosen) ? chosen : (options[0]?.id ?? "");

function initialForm(maintainedProjects: readonly Project[]): BuilderForm {
  return {
    ownerId: maintainedProjects[0]?.id ?? "",
    trigger: TriggerKind.UpstreamEvent,
    upstreamId: "",
    parentId: "",
    eventKind: EventKind.Release,
    minSeverity: Severity.Major,
    action: ActionKind.Bounty,
    amount: DEFAULT_ESCROW_ETH,
    reward: DEFAULT_PATCH_REWARD_ETH,
    payeeId: "",
    expiryDate: defaultExpiry(),
  };
}

/** The plain-English preview of the form, with zero amounts until the form is valid. */
function previewSentence(
  form: BuilderForm,
  built: ReturnType<typeof buildCreateParams>,
  nameOf: (id: string) => string,
) {
  const following = form.trigger === TriggerKind.CommitmentExecuted;
  return buildSentence({
    trigger: form.trigger,
    sourceName: following ? `#${form.parentId === "" ? "?" : form.parentId}` : shortName(nameOf(form.upstreamId)),
    eventKind: form.eventKind,
    minSeverity: form.minSeverity,
    action: form.action,
    amountWei: built.ok ? built.value : 0n,
    payeeName: shortName(nameOf(form.payeeId)),
    rewardWei: built.ok ? built.params.reward : 0n,
    expiryDate: new Date(`${form.expiryDate}T00:00:00Z`),
  });
}

/**
 * State of the commitment builder and everything derived from it: the selections that are still
 * valid for the chosen owner, the validated contract call, and the plain-English preview.
 */
export function useCommitmentForm({
  projects,
  commitments,
  maintainedProjects,
  dependenciesOf,
  conditionAddress,
}: FormInputs) {
  const [form, setForm] = useState<BuilderForm>(() => initialForm(maintainedProjects));
  const set = <K extends keyof BuilderForm>(key: K, value: BuilderForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  // A selection that no longer fits (e.g. after switching owner) falls back to the first valid one.
  const ownerId = keepOrFirst(form.ownerId, maintainedProjects);
  const upstreams = dependenciesOf(ownerId);
  const upstreamId = keepOrFirst(form.upstreamId, upstreams);
  const payeeId = form.payeeId === "" ? (upstreams[0]?.id ?? projects[0]?.id ?? "") : form.payeeId;

  const effective = useMemo<BuilderForm>(
    () => ({ ...form, ownerId, upstreamId, payeeId }),
    [form, ownerId, upstreamId, payeeId],
  );
  const built = useMemo(
    () => buildCreateParams(effective, projects, conditionAddress),
    [effective, projects, conditionAddress],
  );
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? "?";

  return {
    form: effective,
    set,
    upstreams,
    followable: commitments.filter((c) => isLive(c.status)),
    nameOf,
    built,
    sentence: previewSentence(effective, built, nameOf),
  };
}
