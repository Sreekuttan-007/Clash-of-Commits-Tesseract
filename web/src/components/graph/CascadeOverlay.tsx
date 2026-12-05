import { animate } from "framer-motion";
import { FlaskConical, RotateCcw, X, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { TRAVEL_MS, type PlayerState } from "@/hooks/cascadePlayer";
import type { CascadeStep } from "@/lib/cascade";
import { ACTION_LABEL, shortName, type Ecosystem } from "@/lib/domain";
import { formatEth } from "@/lib/format";
import { CASCADE_COLOR } from "./nodes";

/** Particles take about this long to reach a node; captions and the counter land with them. */
const ARRIVAL_MS = TRAVEL_MS;

function caption(step: CascadeStep, eco: Ecosystem): string {
  const c = eco.commitments.find((x) => x.id === step.commitmentId);
  const owner = shortName(eco.projects.find((p) => p.id === step.projectId)?.name ?? "?");
  const what = c ? ACTION_LABEL[c.action] : "commitment";
  const eth = formatEth(step.amountWei);
  switch (step.kind) {
    case "opened":
      return `${owner}'s ${eth} ETH ${what} opens for claims`;
    case "paid":
      return `${owner} #${step.commitmentId} pays ${eth} ETH`;
    case "paused":
      return `${owner} #${step.commitmentId} pauses and lends ${eth} ETH to the patch bounty`;
    case "resumed":
      return `${owner} #${step.commitmentId} resumes with ${eth} ETH`;
    case "drained":
      return `${owner} #${step.commitmentId} is fully lent to the patch bounty`;
    case "skipped":
      return `${owner} #${step.commitmentId} is skipped: its condition is not met`;
  }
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
  const { cascade, schedule, key } = playback;
  const source = shortName(ecosystem.projects.find((p) => p.id === cascade.sourceProjectId)?.name ?? "upstream");
  const lines = useMemo(
    () => [
      {
        at: 0,
        text: `${source} ${cascade.mode === "preview" ? "would ship" : "ships"} a breaking change`,
        color: "var(--color-amber)",
      },
      ...cascade.steps.map((s, i) => ({
        at: schedule.startMs[i]! + ARRIVAL_MS,
        text: caption(s, ecosystem),
        color: CASCADE_COLOR[s.kind],
      })),
    ],
    [cascade, schedule, ecosystem, source],
  );
  const payouts = cascade.steps.filter((s) => s.kind === "paid").length;

  // Reveal each caption, and add each payout to the counter, as its burst lands.
  const [shown, setShown] = useState(1);
  const [target, setTarget] = useState(0n);
  useEffect(() => {
    setShown(1);
    setTarget(0n);
    const timers = lines.slice(1).map((line, i) => setTimeout(() => setShown(i + 2), line.at));
    let running = 0n;
    cascade.steps.forEach((s, i) => {
      if (s.kind !== "paid") return;
      running += s.amountWei;
      const value = running;
      timers.push(setTimeout(() => setTarget(value), schedule.startMs[i]! + ARRIVAL_MS));
    });
    return () => timers.forEach(clearTimeout);
  }, [key, lines, cascade, schedule]);

  // The counter tweens toward each new total instead of jumping.
  const counter = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  useEffect(() => {
    const to = Number(target) / 1e18;
    const controls = animate(from.current, to, {
      duration: 0.6,
      ease: "easeOut",
      onUpdate: (v) => {
        from.current = v;
        if (counter.current) counter.current.textContent = v.toFixed(v >= 1 ? 2 : 3).replace(/\.?0+$/, "") || "0";
      },
    });
    return () => controls.stop();
  }, [target]);
  useEffect(() => {
    from.current = 0;
  }, [key]);

  const visible = lines.slice(0, shown).slice(-2);

  return (
    <>
      {/* Running total of ETH that moved. */}
      <div className="pointer-events-auto absolute left-4 top-4 z-10 flex items-center gap-3 rounded-2xl border border-line bg-surface/95 py-2.5 pl-4 pr-2 shadow-lg backdrop-blur">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-ok/12 text-ok">
          <Zap className="h-4 w-4" aria-hidden />
        </span>
        <div>
          <p className="font-display text-xl font-bold tabular-nums leading-none">
            <span ref={counter}>0</span> <span className="text-sm font-semibold text-muted">ETH moved</span>
          </p>
          <p className="mt-1 text-xs text-muted">
            {payouts} payout{payouts === 1 ? "" : "s"} across {schedule.levels} level{schedule.levels === 1 ? "" : "s"}
          </p>
        </div>
        <div className="ml-2 flex flex-col gap-1">
          <button
            type="button"
            onClick={onReplay}
            className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-fg"
            aria-label="Replay cascade"
            title="Replay"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-fg"
            aria-label="Close cascade view"
            title="Close"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      </div>

      {/* Narration, newest line last. Read out to screen readers as it appears. */}
      <div className="pointer-events-none absolute inset-x-4 bottom-3 z-10 flex justify-center">
        <div
          className="w-full max-w-lg rounded-xl border border-line bg-surface/90 px-3.5 py-2 shadow-lg backdrop-blur"
          role="status"
          aria-live="polite"
        >
          {cascade.mode === "preview" && (
            <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-violet/12 px-2 py-0.5 text-[10px] font-semibold text-violet">
              <FlaskConical className="h-3 w-3" aria-hidden />
              Dry run, nothing is sent
            </span>
          )}
          <ol className="space-y-0.5">
            {visible.map((line, i) => (
              <li
                key={`${key}-${line.text}-${line.at}`}
                className={`kc-flip flex items-center gap-2 text-[13px] ${i === visible.length - 1 ? "font-semibold text-fg" : "text-muted"}`}
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: line.color }} aria-hidden />
                {line.text}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </>
  );
}
