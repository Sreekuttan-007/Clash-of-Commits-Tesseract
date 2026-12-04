import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Coins, GitBranch } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { StatusBadge } from "@/components/status";
import { ACTION_LABEL, shortName } from "@/lib/domain";
import { formatEth } from "@/lib/format";
import type { CommitmentNodeData, ProjectNodeData } from "@/lib/graph";
import { cn } from "@/lib/utils";

const ring = (affected: boolean, selected: boolean) =>
  cn(
    "w-full rounded-md border bg-surface text-left transition-colors",
    selected ? "border-cyan bg-surface-2" : "border-line hover:bg-surface-2",
    // The blast radius preview marks what an event would touch.
    affected && "outline outline-2 outline-offset-2 outline-amber",
  );

/** Selecting happens through a real button, so keyboard and screen reader users can reach it. */
export function ProjectNode({ data }: NodeProps) {
  const d = data as ProjectNodeData & { onSelect: () => void };
  return (
    <div style={{ width: 290 }}>
      <Handle type="target" position={Position.Top} className="!bg-line" />
      <button
        type="button"
        onClick={d.onSelect}
        className={cn(ring(d.affected, d.selected), "flex items-center gap-3 p-3")}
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

export function CommitmentNode({ data }: NodeProps) {
  const d = data as CommitmentNodeData & { onSelect: () => void };
  const c = d.commitment;
  return (
    <div style={{ width: 250 }}>
      <Handle type="target" position={Position.Top} className="!bg-line" />
      <button
        type="button"
        onClick={d.onSelect}
        className={cn(ring(d.affected, d.selected), "flex flex-col gap-1.5 p-2.5")}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">
            <span className="sr-only">Commitment </span>#{c.id} <span className="text-xs font-normal text-muted">{d.ownerName}</span>
          </span>
          <StatusBadge status={c.status} />
        </span>
        <span className="truncate text-xs text-muted">When {d.when}</span>
        <span className="text-xs">
          <span className="font-medium tabular-nums">{formatEth(c.escrow || c.amount)} ETH</span> <span className="text-muted">{ACTION_LABEL[c.action]}</span>
        </span>
      </button>
      <Handle type="source" position={Position.Bottom} className="!bg-line" />
    </div>
  );
}
