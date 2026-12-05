import {
  EventKind,
  SEVERITY_LABEL,
  Severity,
  TriggerKind,
  ActionKind,
  type Commitment,
  type Project,
} from "@/lib/domain";
import type { BuilderForm } from "@/lib/params";
import { ProjectOptions, SlotInput, SlotSelect } from "./slots";

type Set = <K extends keyof BuilderForm>(key: K, value: BuilderForm[K]) => void;

/** WHEN part: an upstream event of some kind and severity, or another commitment paying out. */
export function TriggerClause({
  form,
  set,
  upstreams,
  followable,
  nameOf,
}: {
  form: BuilderForm;
  set: Set;
  upstreams: readonly Project[];
  followable: readonly Commitment[];
  nameOf: (id: string) => string;
}) {
  if (form.trigger === TriggerKind.CommitmentExecuted) {
    return (
      <SlotSelect label="Commitment to follow" value={form.parentId} onChange={(v) => set("parentId", v)}>
        <option value="">choose…</option>
        {followable.map((c) => (
          <option key={c.id} value={c.id}>
            #{c.id} ({nameOf(c.projectId)})
          </option>
        ))}
      </SlotSelect>
    );
  }
  return (
    <>
      <SlotSelect label="Upstream project" value={form.upstreamId} onChange={(v) => set("upstreamId", v)}>
        {upstreams.length === 0 && <option value="">no dependencies</option>}
        <ProjectOptions projects={upstreams} />
      </SlotSelect>
      <span>publishes a</span>
      <SlotSelect
        label="Kind of event"
        value={form.eventKind}
        onChange={(v) => set("eventKind", Number(v) as EventKind)}
      >
        <option value={EventKind.Release}>release</option>
        <option value={EventKind.Advisory}>security advisory</option>
      </SlotSelect>
      <span>of severity at least</span>
      <SlotSelect
        label="Minimum severity"
        value={form.minSeverity}
        onChange={(v) => set("minSeverity", Number(v) as Severity)}
      >
        {SEVERITY_LABEL.map((label, i) => (
          <option key={label} value={i}>
            {label}
          </option>
        ))}
      </SlotSelect>
    </>
  );
}

/** THEN part: the action, who is funded for a grant, the patch reward, and the escrow amount. */
export function ActionClause({ form, set, projects }: { form: BuilderForm; set: Set; projects: readonly Project[] }) {
  return (
    <>
      <SlotSelect label="Action" value={form.action} onChange={(v) => set("action", Number(v) as ActionKind)}>
        <option value={ActionKind.Bounty}>open a migration bounty</option>
        <option value={ActionKind.Grant}>pay a grant</option>
        <option value={ActionKind.PatchBounty}>open a patch bounty</option>
      </SlotSelect>
      {form.action === ActionKind.Grant && (
        <>
          <span>to</span>
          <SlotSelect label="Funded project" value={form.payeeId} onChange={(v) => set("payeeId", v)}>
            <ProjectOptions projects={projects} />
          </SlotSelect>
        </>
      )}
      {form.action === ActionKind.PatchBounty && (
        <>
          <span>rewarding</span>
          <SlotInput label="Patch reward in ETH" value={form.reward} onChange={(v) => set("reward", v)} />
          <span>ETH, escrowing</span>
        </>
      )}
      <SlotInput label="Escrow amount in ETH" value={form.amount} onChange={(v) => set("amount", v)} />
    </>
  );
}
