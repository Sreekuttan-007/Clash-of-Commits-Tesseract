import { useEffect, useMemo, useState } from "react";
import { Play } from "lucide-react";
import { useReadContract } from "wagmi";
import { Button } from "@/components/ui/button";
import { cascadeFromPreview, type Cascade } from "@/lib/cascade";
import { Section } from "@/components/ui/card";
import { Label, Select } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/skeleton";
import { useContracts } from "@/hooks/deployment";
import {
  EventKind,
  type Ecosystem,
  SEVERITY_LABEL,
  SKIP_LABEL,
  type Severity,
  StepKind,
  shortName,
} from "@/lib/domain";
import { formatEth } from "@/lib/format";

interface Step {
  id: bigint;
  depth: number;
  kind: number;
  reason: number;
  amount: bigint;
}

const STEP_TEXT: Record<number, (s: Step) => string> = {
  [StepKind.Triggered]: (s) => `opens for claims (${formatEth(s.amount)} ETH at stake)`,
  [StepKind.Executed]: (s) => `pays ${formatEth(s.amount)} ETH`,
  [StepKind.Paused]: (s) => `paused; lends ${formatEth(s.amount)} ETH to the patch bounty`,
  [StepKind.Resumed]: (s) => `resumes with ${formatEth(s.amount)} ETH`,
  [StepKind.Drained]: () => "fully lent; nothing left to resume",
  [StepKind.Skipped]: (s) => `skipped: ${SKIP_LABEL[s.reason]}`,
};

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
  const { blast } = useContracts();
  const upstreams = useMemo(() => {
    const ids = new Set(ecosystem?.dependencies.map((d) => d.upstream));
    return (ecosystem?.projects ?? []).filter((p) => ids.has(p.id));
  }, [ecosystem]);

  const [upstreamId, setUpstreamId] = useState("");
  const [kind, setKind] = useState<EventKind>(EventKind.Release);
  const [severity, setSeverity] = useState<Severity>(3);
  // An empty selection means "the first upstream in the list".
  const chosen = (upstreamId === "" ? upstreams[0]?.id : upstreamId) ?? "";

  const { data, isLoading, error } = useReadContract({
    ...blast,
    functionName: "preview",
    args: [chosen as `0x${string}`, kind, severity],
    query: { enabled: chosen !== "", refetchInterval: 5_000 },
  });

  const steps = (data?.[0] ?? []) as readonly Step[];
  const totalWei = (data?.[1] ?? 0n);
  const nameOfCommitment = (id: bigint) => {
    const c = ecosystem?.commitments[Number(id)];
    return c ? shortName(ecosystem?.projects.find((p) => p.id === c.projectId)?.name ?? "?") : "?";
  };

  // Highlight what the event would touch in the graph.
  useEffect(() => {
    const touched = steps.filter((s) => s.kind !== StepKind.Skipped);
    const commitments = new Set(touched.map((s) => Number(s.id)));
    const projects = new Set<string>();
    for (const id of commitments) {
      const owner = ecosystem?.commitments[id]?.projectId;
      if (owner) projects.add(owner);
    }
    onAffectedChange(commitments, projects);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, ecosystem]);
  useEffect(() => () => onAffectedChange(new Set(), new Set()), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Section title="Blast radius" hint="Dry run from the contract. Nothing is sent.">
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <Label htmlFor="blast-upstream">Upstream</Label>
          <Select id="blast-upstream" value={chosen} onChange={(e) => setUpstreamId(e.target.value)}>
            {upstreams.map((p) => (
              <option key={p.id} value={p.id}>
                {shortName(p.name)}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="blast-kind">Event</Label>
          <Select id="blast-kind" value={kind} onChange={(e) => setKind(Number(e.target.value) as EventKind)}>
            <option value={EventKind.Release}>Release</option>
            <option value={EventKind.Advisory}>Advisory</option>
          </Select>
        </div>
        <div>
          <Label htmlFor="blast-severity">Severity</Label>
          <Select id="blast-severity" value={severity} onChange={(e) => setSeverity(Number(e.target.value) as Severity)}>
            {SEVERITY_LABEL.map((label, i) => (
              <option key={label} value={i}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-24" />
      ) : error ? (
        <p role="alert" className="text-sm text-bad">
          Could not read the preview: {error.message.split("\n")[0]}
        </p>
      ) : steps.length === 0 ? (
        <p className="text-sm text-muted">Nothing is subscribed to this kind of event yet.</p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm" aria-live="polite">
              <strong className="font-semibold tabular-nums">{formatEth(totalWei)} ETH</strong> would move across{" "}
              {steps.filter((s) => s.kind === StepKind.Executed).length} payouts.
            </p>
            {onPlay && ecosystem && (
              <Button
                variant="primary"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  const cascade = cascadeFromPreview(steps, ecosystem, chosen as `0x${string}`);
                  if (cascade) onPlay(cascade);
                }}
              >
                <Play className="h-3.5 w-3.5" aria-hidden />
                Play cascade
              </Button>
            )}
          </div>
          <ol className="space-y-1.5" aria-label="Cascade order">
            {steps.map((step, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_1fr] gap-1 text-sm" style={{ paddingLeft: Math.min(step.depth, 4) * 14 }}>
                <span className="tabular-nums text-muted">{i + 1}.</span>
                <span className={step.kind === StepKind.Skipped ? "text-muted" : undefined}>
                  <strong className="font-semibold">#{step.id.toString()}</strong> ({nameOfCommitment(step.id)}) {STEP_TEXT[step.kind]?.(step)}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Section>
  );
}
