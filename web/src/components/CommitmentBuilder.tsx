import { Loader2, Send } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form";
import {
  ActionKind,
  type Commitment,
  EventKind,
  type Project,
  SEVERITY_LABEL,
  Severity,
  TriggerKind,
  isLive,
  shortName,
} from "@/lib/domain";
import { buildCreateParams, type BuilderForm, type CreateParams } from "@/lib/params";
import { buildSentence } from "@/lib/sentence";

export interface CommitmentBuilderProps {
  projects: readonly Project[];
  commitments: readonly Commitment[];
  /** Projects the connected account maintains; only these can own a commitment. */
  maintainedProjects: readonly Project[];
  dependenciesOf: (projectId: string) => readonly Project[];
  conditionAddress: Address;
  busy?: boolean;
  onSubmit: (params: CreateParams, value: bigint) => void | Promise<void>;
}

const defaultExpiry = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const minExpiry = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

/** A slot in the sentence: a visible word with the control inline, labelled for screen readers. */
function Slot({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center align-middle" title={label}>
      {children}
    </span>
  );
}

/**
 * "WHEN [upstream] publishes a [severity] release, IF [condition], THEN [bounty or grant]
 * [amount] ETH, expires [date]". It previews the sentence in plain English, then hands the
 * validated contract call to `onSubmit`, which signs and escrows.
 */
export function CommitmentBuilder(props: CommitmentBuilderProps) {
  const { projects, commitments, maintainedProjects } = props;
  const [form, setForm] = useState<BuilderForm>(() => ({
    ownerId: maintainedProjects[0]?.id ?? "",
    trigger: TriggerKind.UpstreamEvent,
    upstreamId: "",
    parentId: "",
    eventKind: EventKind.Release,
    minSeverity: Severity.Major,
    action: ActionKind.Bounty,
    amount: "1",
    reward: "0.12",
    payeeId: "",
    expiryDate: defaultExpiry(),
  }));
  const set = <K extends keyof BuilderForm>(key: K, value: BuilderForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const ownerId = maintainedProjects.some((p) => p.id === form.ownerId) ? form.ownerId : (maintainedProjects[0]?.id ?? "");
  const upstreams = props.dependenciesOf(ownerId);
  const upstreamId = upstreams.some((p) => p.id === form.upstreamId) ? form.upstreamId : (upstreams[0]?.id ?? "");
  const followable = commitments.filter((c) => isLive(c.status));
  const effective: BuilderForm = { ...form, ownerId, upstreamId, payeeId: form.payeeId || (upstreams[0]?.id ?? projects[0]?.id ?? "") };

  const built = useMemo(
    () => buildCreateParams(effective, projects, props.conditionAddress),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(effective), projects, props.conditionAddress],
  );

  const name = (id: string) => projects.find((p) => p.id === id)?.name ?? "?";
  const sentence = buildSentence({
    trigger: form.trigger,
    sourceName: form.trigger === TriggerKind.CommitmentExecuted ? `#${form.parentId || "?"}` : shortName(name(upstreamId)),
    eventKind: form.eventKind,
    minSeverity: form.minSeverity,
    action: form.action,
    amountWei: built.ok ? built.value : 0n,
    payeeName: shortName(name(effective.payeeId)),
    rewardWei: built.ok ? built.params.reward : 0n,
    expiryDate: new Date(`${form.expiryDate}T00:00:00Z`),
  });

  const cannotOwn = maintainedProjects.length === 0;
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (built.ok) void props.onSubmit(built.params, built.value);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create a commitment</CardTitle>
        <CardDescription>Funds are escrowed and the rule is enforced on-chain.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4" aria-describedby="builder-preview">
          <fieldset disabled={cannotOwn || props.busy} className="space-y-4">
            <legend className="sr-only">Commitment rule</legend>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-3 text-sm leading-9">
              <span className="text-xs font-semibold">AS</span>
              <Slot label="Owning project">
                <Select aria-label="Owning project" value={ownerId} onChange={(e) => set("ownerId", e.target.value)} className="w-auto">
                  {maintainedProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Slot>
              <span className="text-xs font-semibold">WHEN</span>
              <Slot label="Trigger type">
                <Select aria-label="Trigger type" value={form.trigger} onChange={(e) => set("trigger", Number(e.target.value) as TriggerKind)} className="w-auto">
                  <option value={TriggerKind.UpstreamEvent}>an upstream publishes</option>
                  <option value={TriggerKind.CommitmentExecuted}>a commitment pays out</option>
                </Select>
              </Slot>
              {form.trigger === TriggerKind.UpstreamEvent ? (
                <>
                  <Slot label="Upstream project">
                    <Select aria-label="Upstream project" value={upstreamId} onChange={(e) => set("upstreamId", e.target.value)} className="w-auto">
                      {upstreams.length === 0 && <option value="">no dependencies</option>}
                      {upstreams.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </Slot>
                  <span>publishes a</span>
                  <Slot label="Kind of event">
                    <Select aria-label="Kind of event" value={form.eventKind} onChange={(e) => set("eventKind", Number(e.target.value) as EventKind)} className="w-auto">
                      <option value={EventKind.Release}>release</option>
                      <option value={EventKind.Advisory}>security advisory</option>
                    </Select>
                  </Slot>
                  <span>of severity at least</span>
                  <Slot label="Minimum severity">
                    <Select aria-label="Minimum severity" value={form.minSeverity} onChange={(e) => set("minSeverity", Number(e.target.value) as Severity)} className="w-auto">
                      {SEVERITY_LABEL.map((label, i) => (
                        <option key={label} value={i}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </Slot>
                </>
              ) : (
                <Slot label="Commitment to follow">
                  <Select aria-label="Commitment to follow" value={form.parentId} onChange={(e) => set("parentId", e.target.value)} className="w-auto">
                    <option value="">choose…</option>
                    {followable.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.id} ({name(c.projectId)})
                      </option>
                    ))}
                  </Select>
                </Slot>
              )}
              <span className="text-xs font-semibold">IF</span>
              <span className="rounded-md border border-line px-2.5 py-1 text-muted">
                {form.trigger === TriggerKind.UpstreamEvent ? "the signed event verifies on-chain" : "the parent commitment executed"}
              </span>
              <span className="text-xs font-semibold">THEN</span>
              <Slot label="Action">
                <Select aria-label="Action" value={form.action} onChange={(e) => set("action", Number(e.target.value) as ActionKind)} className="w-auto">
                  <option value={ActionKind.Bounty}>open a migration bounty</option>
                  <option value={ActionKind.Grant}>pay a grant</option>
                  <option value={ActionKind.PatchBounty}>open a patch bounty</option>
                </Select>
              </Slot>
              {form.action === ActionKind.Grant && (
                <>
                  <span>to</span>
                  <Slot label="Funded project">
                    <Select aria-label="Funded project" value={effective.payeeId} onChange={(e) => set("payeeId", e.target.value)} className="w-auto">
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </Slot>
                </>
              )}
              {form.action === ActionKind.PatchBounty && (
                <>
                  <span>rewarding</span>
                  <Slot label="Patch reward in ETH">
                    <Input aria-label="Patch reward in ETH" inputMode="decimal" value={form.reward} onChange={(e) => set("reward", e.target.value)} className="w-24" />
                  </Slot>
                  <span>ETH, escrowing</span>
                </>
              )}
              <Slot label="Escrow amount in ETH">
                <Input aria-label="Escrow amount in ETH" inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} className="w-24" />
              </Slot>
              <span>ETH, expires</span>
              <Slot label="Expiry date">
                <Input aria-label="Expiry date" type="date" min={minExpiry()} value={form.expiryDate} onChange={(e) => set("expiryDate", e.target.value)} className="w-auto" />
              </Slot>
            </p>
          </fieldset>

          <div id="builder-preview" className="rounded-md border border-line bg-surface-2 p-3 text-sm">
            <p className="sr-only">Plain-English preview</p>
            <p data-testid="sentence-preview">{sentence}</p>
          </div>

          {cannotOwn && (
            <p role="note" className="text-sm text-amber">
              The connected account maintains no project. Switch to a maintainer (for example project-b) to create a commitment.
            </p>
          )}
          {!built.ok && !cannotOwn && (
            <p role="note" className="text-sm text-muted">
              {built.problem}
            </p>
          )}

          <Button type="submit" variant="primary" disabled={!built.ok || cannotOwn || props.busy}>
            {props.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            Sign and deposit escrow
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
