import { MousePointerClick } from "lucide-react";

/** One legend line: a short stroke sample and its meaning. */
function LegendLine({ stroke, width, dash, label }: { stroke: string; width: number; dash?: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg width="22" height="6" aria-hidden>
        <line x1="0" y1="3" x2="22" y2="3" stroke={stroke} strokeWidth={width} strokeDasharray={dash} />
      </svg>
      {label}
    </li>
  );
}

/** The graph's title, hint and legend. The title labels the graph's section (`graph-title`). */
export function GraphHeader() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line px-5 py-3.5">
      <div>
        <h2 id="graph-title" className="text-base font-semibold">
          Dependency graph
        </h2>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
          <MousePointerClick className="h-3.5 w-3.5" aria-hidden />
          Click a project or commitment for a quick explanation
        </p>
      </div>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
        <LegendLine stroke="var(--color-edge)" width={1.5} dash="2 4" label="Depends on" />
        <LegendLine stroke="var(--color-amber)" width={2} label="Upstream trigger" />
        <LegendLine stroke="var(--color-cyan)" width={2} label="Cascade" />
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm ring-2 ring-amber/70" aria-hidden />
          In blast radius
        </li>
      </ul>
    </header>
  );
}
