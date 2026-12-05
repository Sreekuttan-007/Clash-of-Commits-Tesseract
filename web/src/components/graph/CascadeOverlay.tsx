import { animate } from "framer-motion";
import { FlaskConical, RotateCcw, X, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TRAVEL_MS, type PlayerState } from "@/hooks/cascadePlayer";
import type { CascadeStep } from "@/lib/cascade";
import { ACTION_LABEL, shortName, type Ecosystem } from "@/lib/domain";
import { formatEth } from "@/lib/format";
import { CASCADE_COLOR } from "./nodes";

/** Particles take about this long to reach a node; captions and the counter land with them. */
const ARRIVAL_MS = TRAVEL_MS;

/** What a caption needs: who owns the commitment, its id, the ETH involved and what kind it is. */
interface CaptionParts {
  owner: string;
  id: number;
  eth: string;
  what: string;
}

const CAPTION: Record<CascadeStep["kind"], (p: CaptionParts) => string> = {
  opened: (p) => `${p.owner}'s ${p.eth} ETH ${p.what} opens for claims`,
  paid: (p) => `${p.owner} #${p.id} pays ${p.eth} ETH`,
  paused: (p) => `${p.owner} #${p.id} pauses and lends ${p.eth} ETH to the patch bounty`,
  resumed: (p) => `${p.owner} #${p.id} resumes with ${p.eth} ETH`,
  drained: (p) => `${p.owner} #${p.id} is fully lent to the patch bounty`,
  skipped: (p) => `${p.owner} #${p.id} is skipped: its condition is not met`,
};

function caption(step: CascadeStep, eco: Ecosystem): string {
  const c = eco.commitments.find((x) => x.id === step.commitmentId);
  return CAPTION[step.kind]({
    owner: shortName(eco.projects.find((p) => p.id === step.projectId)?.name ?? "?"),
    id: step.commitmentId,
    eth: formatEth(step.amountWei),
    what: c ? ACTION_LABEL[c.action] : "commitment",
  });
}

interface NarrationLine {
  at: number;
  text: string;
  color: string;
}

/** The narration: an opening line, then one caption per step, timed to land with its burst. */
function useNarration({ cascade, schedule }: PlayerState, ecosystem: Ecosystem): NarrationLine[] {
  const source = shortName(ecosystem.projects.find((p) => p.id === cascade.sourceProjectId)?.name ?? "upstream");
  return useMemo(
    () => [
      {
        at: 0,
        text: `${source} ${cascade.mode === "preview" ? "would ship" : "ships"} a breaking change`,
        color: "var(--color-amber)",
      },
      ...cascade.steps.map((s, i) => ({
        at: (schedule.startMs[i] ?? 0) + ARRIVAL_MS,
        text: caption(s, ecosystem),
        color: CASCADE_COLOR[s.kind],
      })),
    ],
    [cascade, schedule, ecosystem, source],
  );
}

/** Running totals of paid wei, each with the moment it lands. */
function payoutTimeline({ cascade, schedule }: PlayerState): { at: number; total: bigint }[] {
  const timeline: { at: number; total: bigint }[] = [];
  let running = 0n;
  cascade.steps.forEach((s, i) => {
    if (s.kind !== "paid") return;
    running += s.amountWei;
    timeline.push({ at: (schedule.startMs[i] ?? 0) + ARRIVAL_MS, total: running });
  });
  return timeline;
}

/** Reveals each caption, and raises the paid total, as its burst lands. */
function useReveal(playback: PlayerState, lines: readonly NarrationLine[]) {
  const [shown, setShown] = useState(1);
  const [target, setTarget] = useState(0n);
  useEffect(() => {
    setShown(1);
    setTarget(0n);
    const timers = lines.slice(1).map((line, i) => setTimeout(() => setShown(i + 2), line.at));
    for (const { at, total } of payoutTimeline(playback)) timers.push(setTimeout(() => setTarget(total), at));
    return () => timers.forEach(clearTimeout);
  }, [playback, lines]);
  return { shown, target };
}

/** Formats an ETH amount for the counter: 2 decimals from 1 ETH, 3 below, trailing zeros dropped. */
const counterText = (eth: number) => eth.toFixed(eth >= 1 ? 2 : 3).replace(/\.?0+$/, "") || "0";

/** A ref for the counter's text, tweened toward each new total instead of jumping. */
function useTweenedCounter(target: bigint, key: number) {
  const counter = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  useEffect(() => {
    const controls = animate(from.current, Number(target) / 1e18, {
      duration: 0.6,
      ease: "easeOut",
      onUpdate: (v) => {
        from.current = v;
        if (counter.current) counter.current.textContent = counterText(v);
      },
    });
    return () => controls.stop();
  }, [target]);
  useEffect(() => {
    from.current = 0;
  }, [key]);
  return counter;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function OverlayButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-fg"
      aria-label={label}
      title={label.split(" ")[0]}
    >
      {children}
    </button>
  );
}

/** The running total of ETH that moved, with replay and close. */
function TotalBadge({
  playback,
  target,
  onReplay,
  onDismiss,
}: {
  playback: PlayerState;
  target: bigint;
  onReplay: () => void;
  onDismiss: () => void;
}) {
  const counter = useTweenedCounter(target, playback.key);
  const payouts = playback.cascade.steps.filter((s) => s.kind === "paid").length;
  return (
    <div className="pointer-events-auto absolute left-4 top-4 z-10 flex items-center gap-3 rounded-2xl border border-line bg-surface/95 py-2.5 pl-4 pr-2 shadow-lg backdrop-blur">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-ok/12 text-ok">
        <Zap className="h-4 w-4" aria-hidden />
      </span>
      <div>
        <p className="font-display text-xl font-bold tabular-nums leading-none">
          <span ref={counter}>0</span> <span className="text-sm font-semibold text-muted">ETH moved</span>
        </p>
        <p className="mt-1 text-xs text-muted">
          {plural(payouts, "payout")} across {plural(playback.schedule.levels, "level")}
        </p>
      </div>
      <div className="ml-2 flex flex-col gap-1">
        <OverlayButton label="Replay cascade" onClick={onReplay}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
        </OverlayButton>
        <OverlayButton label="Close cascade view" onClick={onDismiss}>
          <X className="h-3.5 w-3.5" aria-hidden />
        </OverlayButton>
      </div>
    </div>
  );
}

/** The last two narration lines, newest last; read out to screen readers as they appear. */
function Narration({
  lines,
  preview,
  playKey,
}: {
  lines: readonly NarrationLine[];
  preview: boolean;
  playKey: number;
}) {
  return (
    <div className="pointer-events-none absolute inset-x-4 bottom-3 z-10 flex justify-center">
      <div
        className="w-full max-w-lg rounded-xl border border-line bg-surface/90 px-3.5 py-2 shadow-lg backdrop-blur"
        role="status"
        aria-live="polite"
      >
        {preview && (
          <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-violet/12 px-2 py-0.5 text-[10px] font-semibold text-violet">
            <FlaskConical className="h-3 w-3" aria-hidden />
            Dry run, nothing is sent
          </span>
        )}
        <ol className="space-y-0.5">
          {lines.map((line, i) => (
            <li
              key={`${playKey}-${line.text}-${line.at}`}
              className={`kc-flip flex items-center gap-2 text-[13px] ${i === lines.length - 1 ? "font-semibold text-fg" : "text-muted"}`}
            >
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: line.color }} aria-hidden />
              {line.text}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** Narration and the running total for the cascade that is playing. */
export function CascadeOverlay({
  playback,
  ecosystem,
  onReplay,
  onDismiss,
}: {
  playback: PlayerState;
  ecosystem: Ecosystem;
  onReplay: () => void;
  onDismiss: () => void;
}) {
  const lines = useNarration(playback, ecosystem);
  const { shown, target } = useReveal(playback, lines);
  return (
    <>
      <TotalBadge playback={playback} target={target} onReplay={onReplay} onDismiss={onDismiss} />
      <Narration
        lines={lines.slice(0, shown).slice(-2)}
        preview={playback.cascade.mode === "preview"}
        playKey={playback.key}
      />
    </>
  );
}
