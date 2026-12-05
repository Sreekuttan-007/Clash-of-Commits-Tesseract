import { Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useReadContract } from "wagmi";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/card";
import { Label, Select } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/skeleton";
import { useContracts } from "@/hooks/deployment";
import { cascadeFromPreview, type Cascade } from "@/lib/cascade";
import { EventKind, type Ecosystem, SEVERITY_LABEL, SKIP_LABEL, Severity, StepKind, shortName } from "@/lib/domain";
import { formatEth } from "@/lib/format";
import type { Hex } from "viem";

interface Step {
  id: bigint;
  depth: number;
  kind: number;
  reason: number;
  amount: bigint;
}

/** The preview re-reads the chain this often, so it follows new commitments without a reload. */
const PREVIEW_REFRESH_MS = 5_000;
/** Each cascade level is indented this much, up to four levels. */
const INDENT_PX = 14;
const MAX_INDENT_LEVELS = 4;

const STEP_TEXT: Record<number, (s: Step) => string> = {
  [StepKind.Triggered]: (s) => `opens for claims (${formatEth(s.amount)} ETH at stake)`,
  [StepKind.Executed]: (s) => `pays ${formatEth(s.amount)} ETH`,
  [StepKind.Paused]: (s) => `paused; lends ${formatEth(s.amount)} ETH to the patch bounty`,
  [StepKind.Resumed]: (s) => `resumes with ${formatEth(s.amount)} ETH`,
  [StepKind.Drained]: () => "fully lent; nothing left to resume",
  [StepKind.Skipped]: (s) => `skipped: ${SKIP_LABEL[s.reason]}`,
};

/** Projects that something depends on: the only ones an upstream event can come from. */
function upstreamsOf(ecosystem: Ecosystem | undefined) {
  const ids = new Set(ecosystem?.dependencies.map((d) => d.upstream));
  return (ecosystem?.projects ?? []).filter((p) => ids.has(p.id));
}

/** Commitments the event would touch (skips excluded) and the projects that own them. */
function affectedBy(steps: readonly Step[], ecosystem: Ecosystem | undefined) {
  const commitments = new Set(steps.filter((s) => s.kind !== StepKind.Skipped).map((s) => Number(s.id)));
  const projects = new Set<string>();
  for (const id of commitments) {
    const owner = ecosystem?.commitments[id]?.projectId;
    if (owner) projects.add(owner);
  }
  return { commitments, projects };
}

function ownerName(id: bigint, ecosystem: Ecosystem | undefined): string {
  const c = ecosystem?.commitments[Number(id)];
  return c ? shortName(ecosystem?.projects.find((p) => p.id === c.projectId)?.name ?? "?") : "?";
}

/** The answer: how much would move, the ordered steps, and a button to play it on the graph. */
function PreviewResult({
  steps,
  totalWei,
  ecosystem,
  onPlay,
}: {
  steps: readonly Step[];
  totalWei: bigint;
  ecosystem: Ecosystem | undefined;
  onPlay?: () => void;
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm" aria-live="polite">
          <strong className="font-semibold tabular-nums">{formatEth(totalWei)} ETH</strong> would move across{" "}
          {steps.filter((s) => s.kind === StepKind.Executed).length} payouts.
        </p>
        {onPlay && (
          <Button variant="primary" size="sm" className="shrink-0" onClick={onPlay}>
            <Play className="h-3.5 w-3.5" aria-hidden />
            Play cascade
          </Button>
        )}
      </div>
      <ol className="space-y-1.5" aria-label="Cascade order">
        {steps.map((step, i) => (
          <li
            key={i}
            className="grid grid-cols-[1.5rem_1fr] gap-1 text-sm"
            style={{ paddingLeft: Math.min(step.depth, MAX_INDENT_LEVELS) * INDENT_PX }}
          >
            <span className="tabular-nums text-muted">{i + 1}.</span>
            <span className={step.kind === StepKind.Skipped ? "text-muted" : undefined}>
              <strong className="font-semibold">#{step.id.toString()}</strong> ({ownerName(step.id, ecosystem)}){" "}
              {STEP_TEXT[step.kind]?.(step)}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Loading, error, empty, or the result: one of them, in that order. */
function PreviewBody({
  isLoading,
  error,
  steps,
  totalWei,
  ecosystem,
  onPlay,
}: {
  isLoading: boolean;
  error: Error | null;
  steps: readonly Step[];
  totalWei: bigint;
  ecosystem: Ecosystem | undefined;
  onPlay?: () => void;
}) {
  if (isLoading) return <Skeleton className="h-24" />;
  if (error) {
    return (
      <p role="alert" className="text-sm text-bad">
        Could not read the preview: {error.message.split("\n")[0]}
      </p>
    );
  }
  if (steps.length === 0) return <p className="text-sm text-muted">Nothing is subscribed to this kind of event yet.</p>;
  return <PreviewResult steps={steps} totalWei={totalWei} ecosystem={ecosystem} onPlay={onPlay} />;
}

/** The hypothetical event to preview: which upstream, what kind, how severe. */
function useEventChoice(ecosystem: Ecosystem | undefined) {
  const upstreams = useMemo(() => upstreamsOf(ecosystem), [ecosystem]);
  const [upstreamId, setUpstreamId] = useState("");
  const [kind, setKind] = useState<EventKind>(EventKind.Release);
  const [severity, setSeverity] = useState<Severity>(Severity.Critical);
  // An empty selection means "the first upstream in the list".
  const chosen = ((upstreamId === "" ? upstreams[0]?.id : upstreamId) ?? "") as Hex | "";
  return { upstreams, chosen, setUpstreamId, kind, setKind, severity, setSeverity };
}

type EventChoice = ReturnType<typeof useEventChoice>;

/** The three pickers: upstream, event kind and severity. */
function EventPickers({ choice }: { choice: EventChoice }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="col-span-2">
        <Label htmlFor="blast-upstream">Upstream</Label>
        <Select id="blast-upstream" value={choice.chosen} onChange={(e) => choice.setUpstreamId(e.target.value)}>
          {choice.upstreams.map((p) => (
            <option key={p.id} value={p.id}>
              {shortName(p.name)}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <Label htmlFor="blast-kind">Event</Label>
        <Select
          id="blast-kind"
          value={choice.kind}
          onChange={(e) => choice.setKind(Number(e.target.value) as EventKind)}
        >
          <option value={EventKind.Release}>Release</option>
          <option value={EventKind.Advisory}>Advisory</option>
        </Select>
      </div>
      <div>
        <Label htmlFor="blast-severity">Severity</Label>
        <Select
          id="blast-severity"
          value={choice.severity}
          onChange={(e) => choice.setSeverity(Number(e.target.value) as Severity)}
        >
          {SEVERITY_LABEL.map((label, i) => (
            <option key={label} value={i}>
              {label}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}

/**
 * Highlights what the event would touch in the graph, and clears it when the panel goes away.
 */
function useAffectedHighlight(
  steps: readonly Step[],
  ecosystem: Ecosystem | undefined,
  onAffectedChange: (commitments: Set<number>, projects: Set<string>) => void,
) {
  useEffect(() => {
    const { commitments, projects } = affectedBy(steps, ecosystem);
    onAffectedChange(commitments, projects);
  }, [steps, ecosystem, onAffectedChange]);
  useEffect(() => () => onAffectedChange(new Set(), new Set()), [onAffectedChange]);
}

const NO_STEPS: readonly Step[] = [];

/** The contract's `preview` for the chosen event, re-read every few seconds. */
function usePreview({ chosen, kind, severity }: EventChoice) {
  const { blast } = useContracts();
  return useReadContract({
    ...blast,
    functionName: "preview",
    args: [chosen || "0x", kind, severity],
    query: { enabled: chosen !== "", refetchInterval: PREVIEW_REFRESH_MS },
  });
}

/** "Play cascade": the preview as an animated dry run, or undefined when there is nothing to play. */
function playAction(
  steps: readonly Step[],
  ecosystem: Ecosystem | undefined,
  upstream: Hex | "",
  onPlay: ((cascade: Cascade) => void) | undefined,
): (() => void) | undefined {
  if (!onPlay || !ecosystem || !upstream) return undefined;
  return () => {
    const cascade = cascadeFromPreview(steps, ecosystem, upstream);
    if (cascade) onPlay(cascade);
  };
}

/**
 * Asks the BlastRadius contract what a hypothetical upstream event would do: which commitments
 * fire, in what order, and how much ETH moves. It is a `view` call, so nothing is signed or sent.
 */
export function BlastRadiusPanel({
  ecosystem,
  onAffectedChange,
  onPlay,
}: {
  ecosystem: Ecosystem | undefined;
  onAffectedChange: (commitments: Set<number>, projects: Set<string>) => void;
  /** Plays this preview as an animated dry run on the graph. */
  onPlay?: (cascade: Cascade) => void;
}) {
  const choice = useEventChoice(ecosystem);
  const { data, isLoading, error } = usePreview(choice);
  const steps: readonly Step[] = data?.[0] ?? NO_STEPS;
  useAffectedHighlight(steps, ecosystem, onAffectedChange);
  const play = playAction(steps, ecosystem, choice.chosen, onPlay);

  return (
    <Section title="Blast radius" hint="Dry run from the contract. Nothing is sent.">
      <EventPickers choice={choice} />
      <PreviewBody
        isLoading={isLoading}
        error={error}
        steps={steps}
        totalWei={data?.[1] ?? 0n}
        ecosystem={ecosystem}
        onPlay={play}
      />
    </Section>
  );
}
