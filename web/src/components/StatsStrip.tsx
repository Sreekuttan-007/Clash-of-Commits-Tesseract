import { CheckCircle2, Coins, GitBranch, Layers, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Status, type Ecosystem } from "@/lib/domain";
import { formatEth } from "@/lib/format";

const LIVE = new Set<number>([Status.PendingApproval, Status.Open, Status.Triggered, Status.Submitted, Status.Paused]);

function Stat({
  icon: Icon,
  label,
  value,
  unit,
  note,
  chip,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  unit?: string;
  note: string;
  chip: string;
}) {
  // A <dl> group may hold only <dt>/<dd>, so the icon lives inside the term, positioned in the corner.
  return (
    <div className="panel relative flex flex-col px-4 py-3.5">
      <dt className="pr-10 pt-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
        {label}
        <span aria-hidden className={`absolute right-4 top-3.5 grid h-8 w-8 place-items-center rounded-lg ${chip}`}>
          <Icon className="h-4 w-4" />
        </span>
      </dt>
      <dd className="mt-1 font-display text-2xl font-bold tabular-nums tracking-tight">
        {value}
        {unit && <span className="ml-1 text-sm font-semibold text-muted">{unit}</span>}
      </dd>
      <dd className="mt-2 w-fit rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">{note}</dd>
    </div>
  );
}

/** The ecosystem at a glance: how much money is waiting on upstream events, and how much already moved. */
export function StatsStrip({ ecosystem }: { ecosystem: Ecosystem | undefined }) {
  if (!ecosystem) {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[104px] rounded-2xl" />
        ))}
      </div>
    );
  }
  const { commitments, projects, dependencies } = ecosystem;
  const escrowed = commitments.reduce((sum, c) => sum + c.escrow, 0n);
  const executed = commitments.filter((c) => c.status === Status.Executed);
  const paid = executed.reduce((sum, c) => sum + c.amount, 0n);
  const live = commitments.filter((c) => LIVE.has(c.status)).length;

  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat
        icon={Coins}
        label="In escrow"
        value={formatEth(escrowed)}
        unit="ETH"
        note="Locked until a trigger fires"
        chip="bg-cyan/10 text-cyan"
      />
      <Stat
        icon={CheckCircle2}
        label="Paid out"
        value={formatEth(paid)}
        unit="ETH"
        note={`${executed.length} commitment${executed.length === 1 ? "" : "s"} settled`}
        chip="bg-ok/10 text-ok"
      />
      <Stat
        icon={GitBranch}
        label="Live"
        value={String(live)}
        note={`${commitments.length} total on chain`}
        chip="bg-amber/10 text-amber"
      />
      <Stat
        icon={Layers}
        label="Projects"
        value={String(projects.length)}
        note={`${dependencies.length} dependency links`}
        chip="bg-violet/10 text-violet"
      />
    </dl>
  );
}
