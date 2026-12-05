import { ArrowRight, Hammer, ListChecks } from "lucide-react";
import type { PointerEvent } from "react";

/** The workspace banner on the Ecosystem page: what Kascade is, and the two most common next steps. */
/** Moves the torch: writes the pointer position as CSS variables, so no React re-render is needed. */
function followPointer(e: PointerEvent<HTMLElement>) {
  const box = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--torch-x", `${e.clientX - box.left}px`);
  e.currentTarget.style.setProperty("--torch-y", `${e.clientY - box.top}px`);
}

/** The workspace banner: what Kascade does, with shortcuts to create a commitment or open the bounty board. */
export function Hero({ onCreate, onBounties }: { onCreate: () => void; onBounties: () => void }) {
  return (
    <section
      className="hero group relative overflow-hidden rounded-2xl px-6 py-5 text-white sm:px-7"
      aria-labelledby="hero-title"
      onPointerMove={followPointer}
    >
      {/* Torch: a soft light that follows the pointer and lights up the grid underneath it. */}
      <div
        aria-hidden
        className="hero-torch pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
      />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <span className="inline-flex rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/85">
            Kascade workspace
          </span>
          <h2 id="hero-title" className="mt-2.5 font-display text-2xl font-bold leading-tight tracking-tight">
            One release falls, and the funding follows.
          </h2>
          <p className="mt-1.5 text-sm text-white/80">
            Escrowed commitments that pay whoever fixes the fallout when an upstream library breaks, cascading down the
            dependency graph.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex h-10 items-center gap-2.5 rounded-full bg-white pl-4 pr-1 text-sm font-semibold text-[#0f3b2c] shadow-sm transition-transform hover:-translate-y-px"
          >
            Create commitment
            <span className="grid h-8 w-8 place-items-center rounded-full bg-[#e7f1ec]">
              <Hammer className="h-4 w-4" aria-hidden />
            </span>
          </button>
          <button
            type="button"
            onClick={onBounties}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-white/30 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10"
          >
            <ListChecks className="h-4 w-4" aria-hidden />
            Bounty board
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    </section>
  );
}
