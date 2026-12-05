import { Loader2, Send } from "lucide-react";
import type { FormEvent } from "react";
import type { Address } from "viem";
import { ActionClause, TriggerClause } from "@/components/builder/clauses";
import { Keyword, ProjectOptions, SlotInput, SlotSelect } from "@/components/builder/slots";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { minExpiry, useCommitmentForm } from "@/hooks/useCommitmentForm";
import { TriggerKind, type Commitment, type Project } from "@/lib/domain";
import type { CreateParams } from "@/lib/params";

/** Inputs to the builder: the projects to choose from and what to do with a valid commitment. */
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

type FormModel = ReturnType<typeof useCommitmentForm>;

/** The rule as a fill-in sentence: AS … WHEN … IF … THEN … ETH, expires …. */
function RuleSentence({ model, props }: { model: FormModel; props: CommitmentBuilderProps }) {
  const { form, set, upstreams, followable, nameOf } = model;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-3 text-sm leading-9">
      <Keyword>AS</Keyword>
      <SlotSelect label="Owning project" value={form.ownerId} onChange={(v) => set("ownerId", v)}>
        <ProjectOptions projects={props.maintainedProjects} />
      </SlotSelect>
      <Keyword>WHEN</Keyword>
      <SlotSelect label="Trigger type" value={form.trigger} onChange={(v) => set("trigger", Number(v) as TriggerKind)}>
        <option value={TriggerKind.UpstreamEvent}>an upstream publishes</option>
        <option value={TriggerKind.CommitmentExecuted}>a commitment pays out</option>
      </SlotSelect>
      <TriggerClause form={form} set={set} upstreams={upstreams} followable={followable} nameOf={nameOf} />
      <Keyword>IF</Keyword>
      <span className="rounded-md border border-line px-2.5 py-1 text-muted">
        {form.trigger === TriggerKind.UpstreamEvent
          ? "the signed event verifies on-chain"
          : "the parent commitment executed"}
      </span>
      <Keyword>THEN</Keyword>
      <ActionClause form={form} set={set} projects={props.projects} />
      <span>ETH, expires</span>
      <SlotInput
        label="Expiry date"
        type="date"
        min={minExpiry()}
        value={form.expiryDate}
        onChange={(v) => set("expiryDate", v)}
        width="w-auto"
      />
    </p>
  );
}

/** Why the form cannot be sent yet, if it cannot. */
function FormNote({ cannotOwn, problem }: { cannotOwn: boolean; problem?: string }) {
  if (cannotOwn)
    return (
      <p role="note" className="text-sm text-amber">
        The connected account maintains no project. Switch to a maintainer (for example project-b) to create a
        commitment.
      </p>
    );
  if (!problem) return null;
  return (
    <p role="note" className="text-sm text-muted">
      {problem}
    </p>
  );
}

/**
 * "WHEN [upstream] publishes a [severity] release, IF [condition], THEN [bounty or grant]
 * [amount] ETH, expires [date]". It previews the sentence in plain English, then hands the
 * validated contract call to `onSubmit`, which signs and escrows.
 */
export function CommitmentBuilder(props: CommitmentBuilderProps) {
  const model = useCommitmentForm(props);
  const { built, sentence } = model;
  const cannotOwn = props.maintainedProjects.length === 0;
  const blocked = cannotOwn || props.busy;

  const submit = (event: FormEvent) => {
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
          <fieldset disabled={blocked} className="space-y-4">
            <legend className="sr-only">Commitment rule</legend>
            <RuleSentence model={model} props={props} />
          </fieldset>
          <div id="builder-preview" className="rounded-md border border-line bg-surface-2 p-3 text-sm">
            <p className="sr-only">Plain-English preview</p>
            <p data-testid="sentence-preview">{sentence}</p>
          </div>
          <FormNote cannotOwn={cannotOwn} problem={built.ok ? undefined : built.problem} />
          <Button type="submit" variant="primary" disabled={!built.ok || blocked}>
            {props.busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Send className="h-4 w-4" aria-hidden />
            )}
            Sign and deposit escrow
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
