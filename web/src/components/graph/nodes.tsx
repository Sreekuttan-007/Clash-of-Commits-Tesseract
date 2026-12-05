import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Coins, GitBranch } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { StatusBadge } from "@/components/status";
import { STATUS_META } from "@/components/statusMeta";
import { ACTION_LABEL, shortName } from "@/lib/domain";
import { formatEth } from "@/lib/format";
import type { CascadeKind } from "@/lib/cascade";
import { TRAVEL_MS } from "@/hooks/cascadePlayer";
import { CASCADE_STROKE, SIGNAL_COLOR } from "@/lib/cascadeGraph";
import type { NodeSignal } from "@/lib/graph";
import type { CommitmentNodeData, ProjectNodeData } from "@/lib/graph";
import { cn } from "@/lib/utils";

const ring = (affected: boolean, selected: boolean) =>
  cn(
    "kc-slab w-full rounded-lg border text-left",
    selected
      ? "border-cyan [--slab-ring:0_0_0_3px_color-mix(in_oklab,var(--color-cyan)_25%,transparent)]"
      : "border-line",
    // The blast radius preview marks what an event would touch, softly so selection still stands out.
    affected &&
      !selected &&
      "border-amber/60 [--slab-ring:0_0_0_3px_color-mix(in_oklab,var(--color-amber)_14%,transparent)]",
  );

/** Colour of each cascade outcome; the same palette as the edge particles. */
export const CASCADE_COLOR = CASCADE_STROKE;

const RESULT_LABEL: Record<CascadeKind, (eth: string) => string> = {
  opened: (eth) => `Opened · ${eth} ETH`,
  paid: (eth) => `Paid ${eth} ETH`,
  paused: (eth) => `Paused · lent ${eth}`,
  drained: () => "Drained",
  resumed: (eth) => `Resumed · ${eth} ETH`,
  skipped: () => "Skipped",
};

/** Offsets each node's idle glow, so the graph shimmers instead of pulsing in unison. */
function idleDelay(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return `${-(Math.abs(h) % 4500)}ms`;
}

/** The soft idle glow, and the blue rings when a dependency signal reaches or leaves this node. */
function NodeAura({ id, signal }: { id: string; signal?: NodeSignal }) {
  return (
    <>
      <span
        aria-hidden
        className="kc-idle pointer-events-none absolute inset-0 -z-10 rounded-lg"
        style={{ animationDelay: idleDelay(id) }}
      />
      {signal &&
        (signal.origin ? (
          <span key={signal.key} aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -z-10">
            {[0, 300].map((delay) => (
              <span
                key={delay}
                className="kc-shock absolute left-0 top-0 h-24 w-24 rounded-full border-2"
                style={{
                  borderColor: SIGNAL_COLOR,
                  background: `color-mix(in oklab, ${SIGNAL_COLOR} 14%, transparent)`,
                  animationDelay: `${delay}ms`,
                }}
              />
            ))}
          </span>
        ) : (
          <span
            key={signal.key}
            aria-hidden
            className="kc-ping pointer-events-none absolute inset-0 rounded-lg border-2"
            style={{ animationDelay: `${signal.delayMs}ms` }}
          />
        ))}
    </>
  );
}

const STRIPE: Record<string, string> = {
  cyan: "bg-cyan",
  amber: "bg-amber",
  ok: "bg-ok",
  violet: "bg-violet",
  bad: "bg-bad",
  neutral: "bg-muted/50",
};

/** Selecting happens through a real button, so keyboard and screen reader users can reach it. */
export function ProjectNode({ data }: NodeProps) {
  const d = data as ProjectNodeData & { onSelect: () => void };
  // Set only on the project the cascade starts from.
  const fire = d.cascade?.source ? d.cascade : undefined;
  return (
    <div style={{ width: 290 }} className="relative">
      {fire && (
        // Shockwave: the cascade starts here.
        <span key={`shock-${fire.key}`} aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -z-10">
          {[0, 260].map((delay) => (
            <span
              key={delay}
              className="kc-shock absolute left-0 top-0 h-28 w-28 rounded-full border-2"
              style={{
                borderColor: "var(--color-amber)",
                background: "color-mix(in oklab, var(--color-amber) 12%, transparent)",
                animationDelay: `${delay}ms`,
              }}
            />
          ))}
        </span>
      )}
      <NodeAura id={d.projectId} signal={d.signal} />
      <Handle type="target" position={Position.Top} className="!bg-line" />
      <button
        type="button"
        onClick={d.onSelect}
        key={fire ? `fire-${fire.key}` : "idle"}
        className={cn(ring(d.affected, d.selected), "flex items-center gap-3 p-3", fire && "kc-fire")}
        style={fire ? ({ "--kc-color": "var(--color-amber)" } as React.CSSProperties) : undefined}
      >
        {/* The visible text is the accessible name (WCAG 2.5.3); sr-only text adds context. */}
        <Avatar seed={d.maintainer} label={shortName(d.name)} size={40} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">
            <span className="sr-only">Project </span>
            {d.name}
          </span>
          <span className="mt-0.5 flex items-center gap-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <Coins className="h-3.5 w-3.5" aria-hidden />
              {formatEth(d.escrowedWei)} ETH escrowed
            </span>
            <span className="inline-flex items-center gap-1">
              <GitBranch className="h-3.5 w-3.5" aria-hidden />
              {d.liveCount} live<span className="sr-only"> commitments</span>
            </span>
          </span>
          {d.affected && <span className="sr-only">, affected by the previewed event</span>}
        </span>
      </button>
      <Handle type="source" position={Position.Bottom} className="!bg-line" />
    </div>
  );
}

type CascadeMark = NonNullable<CommitmentNodeData["cascade"]>;

/** Extra delay before the escrow bar drains, after the result has flipped in. */
const DRAIN_DELAY_MS = 150;
const COMMITMENT_NODE_WIDTH = 250;

/** While a cascade plays: the result flips in over the status badge, and the escrow bar drains. */
function CascadeResult({ k }: { k: CascadeMark }) {
  const landsAt = k.delayMs + TRAVEL_MS;
  return (
    <>
      <span className="pointer-events-none absolute right-2 top-2 [perspective:400px]" aria-hidden>
        <span
          className="kc-flip inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm"
          style={{ background: CASCADE_COLOR[k.kind], animationDelay: `${landsAt}ms` }}
        >
          {RESULT_LABEL[k.kind](formatEth(k.amountWei))}
        </span>
      </span>
      <span className="absolute inset-x-0 bottom-0 h-1 bg-line/60" aria-hidden>
        <span
          className="kc-drain block h-full"
          style={
            {
              background: CASCADE_COLOR[k.kind],
              animationDelay: `${landsAt + DRAIN_DELAY_MS}ms`,
              "--kc-left": `${k.leftPct}%`,
            } as React.CSSProperties
          }
        />
      </span>
    </>
  );
}

/** The card's text: id and owner with the status, its trigger, and how much it holds. */
function CommitmentSummary({ d }: { d: CommitmentNodeData }) {
  const c = d.commitment;
  return (
    <>
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", STRIPE[STATUS_META[c.status].tone])} />
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">
          <span className="sr-only">Commitment </span>#{c.id}{" "}
          <span className="text-xs font-normal text-muted">{d.ownerName}</span>
        </span>
        <StatusBadge status={c.status} />
      </span>
      <span className="truncate text-xs text-muted">When {d.when}</span>
      <span className="text-xs">
        <span className="font-medium tabular-nums">{formatEth(c.escrow || c.amount)} ETH</span>{" "}
        <span className="text-muted">{ACTION_LABEL[c.action]}</span>
      </span>
    </>
  );
}

/** The fire (or skip) animation's colour and timing, as CSS custom properties. */
const fireStyle = (k: CascadeMark | undefined) =>
  k
    ? ({ "--kc-color": CASCADE_COLOR[k.kind], animationDelay: `${k.delayMs + TRAVEL_MS}ms` } as React.CSSProperties)
    : undefined;

/** A commitment card on the graph: status, trigger and escrow, plus its cascade animation while one plays. */
export function CommitmentNode({ data }: NodeProps) {
  const d = data as CommitmentNodeData & { onSelect: () => void };
  const k = d.cascade;
  return (
    <div style={{ width: COMMITMENT_NODE_WIDTH }} className="relative">
      <NodeAura id={`c${d.commitment.id}`} signal={d.signal} />
      <Handle type="target" position={Position.Top} className="!bg-line" />
      <button
        type="button"
        onClick={d.onSelect}
        key={k ? `fire-${k.key}` : "idle"}
        className={cn(
          ring(d.affected, d.selected),
          "relative flex flex-col gap-1.5 overflow-hidden py-2.5 pl-3.5 pr-2.5",
          k && (k.kind === "skipped" ? "kc-skip" : "kc-fire"),
        )}
        style={fireStyle(k)}
      >
        <CommitmentSummary d={d} />
        {k && <CascadeResult k={k} />}
      </button>
      <Handle type="source" position={Position.Bottom} className="!bg-line" />
    </div>
  );
}
