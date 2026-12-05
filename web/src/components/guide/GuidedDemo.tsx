import { Check, Loader2, Megaphone, Play, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { useReadContract } from "wagmi";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/card";
import type { ActivityEntry } from "@/hooks/activity";
import { useContracts } from "@/hooks/deployment";
import { useDemoRunner } from "@/hooks/useDemoRunner";
import { cascadeFromPreview, type Cascade } from "@/lib/cascade";
import {
  TRACKS,
  chainHasMoved,
  trackProgress,
  type DemoAction,
  type DemoState,
  type DemoStep,
  type DemoTrack,
} from "@/lib/demoScript";
import { EventKind, Severity, type Ecosystem } from "@/lib/domain";
import { cn } from "@/lib/utils";

/** A reset wipes the rehearsal, so it asks for a second click within this window. */
const CONFIRM_WINDOW_MS = 4_000;

/** The Run button's wording: what clicking it will actually do. */
function runLabel(action: DemoAction): string {
  switch (action.kind) {
    case "acknowledge":
      return "Done, next step";
    case "preview":
      return "Play the dry run";
    case "webhook":
      return action.event === "release" ? "Send the release webhook" : "Send the advisory webhook";
    case "withdraw":
      return `Withdraw as ${action.persona}`;
    default:
      return `Run as ${action.persona}`;
  }
}

/** The contract's own prediction for a Critical lib-a release, ready to play as a dry run. */
function usePreviewCascade(ecosystem: Ecosystem | undefined): Cascade | null {
  const { blast } = useContracts();
  const libA = ecosystem?.projects.find((p) => p.name === "acme/lib-a")?.id;
  const { data } = useReadContract({
    ...blast,
    functionName: "preview",
    args: [libA ?? "0x", EventKind.Release, Severity.Critical],
    query: { enabled: libA !== undefined },
  });
  if (!ecosystem || !libA || !data) return null;
  return cascadeFromPreview(data[0], ecosystem, libA);
}

/** The numbered marker: a tick when done, highlighted when current. */
function StepMarker({ index, done, current }: { index: number; done: boolean; current: boolean }) {
  const tone = done ? "bg-ok text-white" : current ? "bg-cyan text-bg" : "bg-surface-2 text-muted";
  return (
    <span
      aria-hidden
      className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold", tone)}
    >
      {done ? <Check className="h-3 w-3" /> : index + 1}
    </span>
  );
}

function StepItem({ step, index, done, current }: { step: DemoStep; index: number; done: boolean; current: boolean }) {
  return (
    <li
      aria-current={current ? "step" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm",
        current && "bg-cyan/10 font-semibold text-fg",
        !current && !done && "text-muted",
      )}
    >
      <StepMarker index={index} done={done} current={current} />
      <span>
        {step.title}
        {done && <span className="sr-only"> (done)</span>}
      </span>
    </li>
  );
}

function StepList({ track, done, current }: { track: DemoTrack; done: readonly boolean[]; current?: DemoStep }) {
  return (
    <ol className="space-y-1" aria-label={`${track.title} steps`}>
      {track.steps.map((step, i) => (
        <StepItem key={step.id} step={step} index={i} done={done[i] ?? false} current={step.id === current?.id} />
      ))}
    </ol>
  );
}

function CurrentStep({ step, running, onRun }: { step: DemoStep; running: boolean; onRun: () => void }) {
  return (
    <div className="space-y-3 rounded-xl border border-cyan/30 bg-cyan/5 p-3.5">
      <p className="flex gap-2 text-sm leading-relaxed">
        <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-cyan" aria-hidden />
        <span>
          <span className="sr-only">Say: </span>
          {step.say}
        </span>
      </p>
      <Button variant="primary" className="w-full" disabled={running} onClick={onRun}>
        {running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
        {running ? "Running…" : runLabel(step.action)}
      </Button>
    </div>
  );
}

function ResetButton({ onReset }: { onReset: () => Promise<void> }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), CONFIRM_WINDOW_MS);
    return () => clearTimeout(id);
  }, [armed]);

  const click = async () => {
    if (!armed) return setArmed(true);
    setBusy(true);
    try {
      await onReset();
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };
  return (
    <Button variant={armed ? "danger" : "ghost"} size="sm" disabled={busy} onClick={() => void click()}>
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
      ) : (
        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
      )}
      {armed ? "Click again to reset the demo" : "Reset demo"}
    </Button>
  );
}

function TrackSwitcher({ trackId, onChange }: { trackId: DemoTrack["id"]; onChange: (id: DemoTrack["id"]) => void }) {
  return (
    <div
      className="inline-flex w-full rounded-lg border border-line bg-surface-2 p-0.5"
      role="group"
      aria-label="Demo track"
    >
      {TRACKS.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={t.id === trackId}
          onClick={() => onChange(t.id)}
          className={cn(
            "flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors",
            t.id === trackId ? "bg-surface text-cyan shadow-sm" : "text-muted hover:text-fg",
          )}
        >
          {t.title}
        </button>
      ))}
    </div>
  );
}

/** What to do now: reset first, run the current step, or nothing left (track complete). Announced politely. */
function NextAction({
  needsReset,
  next,
  finished,
  runner,
}: {
  needsReset: boolean;
  next?: DemoStep;
  finished: boolean;
  runner: ReturnType<typeof useDemoRunner>;
}) {
  return (
    <div aria-live="polite">
      {needsReset && (
        <p role="note" className="rounded-lg bg-amber/10 px-3 py-2 text-sm text-amber">
          This track starts from the freshly seeded ecosystem. Reset the demo first.
        </p>
      )}
      {!needsReset && next && (
        <CurrentStep step={next} running={runner.running === next.id} onRun={() => void runner.run(next)} />
      )}
      {finished && (
        <p className="rounded-lg bg-ok/10 px-3 py-2 text-sm text-ok">
          Track complete. Reset to run it again, or switch tracks.
        </p>
      )}
    </div>
  );
}

/**
 * The presenter's script: two tracks (a breaking release, a security advisory), one step at a
 * time, each with what to say and a Run button that performs it for real. Local demo only.
 */
export function GuidedDemo({
  ecosystem,
  activity,
  onPlay,
  onShowGraph,
  onReset,
}: {
  ecosystem: Ecosystem | undefined;
  activity: readonly ActivityEntry[] | undefined;
  onPlay: (cascade: Cascade) => void;
  onShowGraph: () => void;
  onReset: () => void;
}) {
  const [trackId, setTrackId] = useState<DemoTrack["id"]>("release");
  const preview = usePreviewCascade(ecosystem);
  const runner = useDemoRunner({
    playPreview: () => {
      if (!preview) return false;
      onPlay(preview);
      return true;
    },
    beforeRun: onShowGraph,
    afterReset: onReset,
  });

  const track = TRACKS.find((t) => t.id === trackId) ?? TRACKS[0]!;
  const state: DemoState = { ecosystem, activity, acknowledged: runner.acknowledged };
  const { done, next, finished } = trackProgress(track, state);
  const needsReset = track.id === "advisory" && !done[0] && chainHasMoved(state);

  return (
    <Section
      title="Guided demo"
      hint="Run the story one step at a time. Each step is real: webhooks, signatures, transactions."
    >
      <TrackSwitcher trackId={trackId} onChange={setTrackId} />
      <p className="text-xs text-muted">{track.summary}</p>
      <StepList track={track} done={done} current={next} />
      <NextAction needsReset={needsReset} next={next} finished={finished} runner={runner} />
      <div className="flex justify-end">
        <ResetButton onReset={runner.reset} />
      </div>
    </Section>
  );
}
