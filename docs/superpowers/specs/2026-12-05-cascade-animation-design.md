# Cascade animation for the dependency graph

## Intent

Kascade is judged in a live demo. When an upstream event fires, judges should *feel* the cascade
at once: money moving down the dependency graph, step by step, in the real order. Today the graph
is mostly static; a single amber dot crosses an edge once and is easy to miss.

Every motion must map to a real fact (an order, an amount, a status change). Nothing decorative.

## Goals

- Works for **any** ecosystem graph: no project names, counts or layouts are hard-coded.
- One visible chain reaction per cascade, readable from the back of a room.
- Rehearsable without sending transactions (dry-run playback from the blast radius preview).
- A 3D feel while it plays, without hurting readability the rest of the time.

## Non-goals

- A separate 3D graph engine or a second graph view.
- Changing contracts, the relayer, or how cascades execute.
- Animating unrelated UI (tabs, cards, sidebar).

## Anti-goals (failure even if it works)

- Motion that does not correspond to data (random sparkles, idle wobble on nodes).
- The graph becoming hard to read, or the animation hiding status or amounts.
- Breaking keyboard or screen-reader use, or ignoring reduced motion.

## Constraints

- Existing stack: React 18, @xyflow/react 12, Tailwind 4, framer-motion 11 (already installed).
  No new dependencies.
- Graph nodes are controlled (`EcosystemGraph` keeps measured sizes via `onNodesChange`); edges are
  `PulseEdge`. The layout comes from `buildGraph` in `lib/graph.ts`.
- Light (default) and dark themes; colours come from the CSS tokens.
- `prefers-reduced-motion` must be honoured (existing global rule shortens animations to ~0).

## Approaches considered

1. **Domino cascade on the existing React Flow graph** (picked, with 3).
   Particles, ripples and counters layered on the current graph. Readable, reuses the a11y table
   and themes, moderate work.
2. **Full 3D cascade view in three.js** (rejected). Most "wow", but harder to read on a projector,
   a second graph to maintain, weak accessibility, much more work.
3. **Presenter camera and captions** (picked, combined with 1). The view follows the wave and a
   caption narrates each step.

Picked: 1 + 3, with a 2.5D perspective tilt during playback as the 3D element.

## Design

### Data: one generic step list

A pure function turns either source into the same ordered list:

```ts
interface CascadeStep {
  commitmentId: number;
  parentId: number | null;     // null for steps triggered by the upstream event
  depth: number;               // 0 = directly triggered by the upstream event
  kind: "opened" | "paid" | "paused" | "skipped" | "drained" | "resumed";
  amountWei: bigint;
  projectId: Hex;              // owning project of the commitment
}
interface Cascade { sourceProjectId: Hex; steps: CascadeStep[]; totalWei: bigint; mode: "live" | "preview" }
```

- **Live:** built from activity events seen in the last few seconds (`CommitmentTriggered`,
  `CommitmentExecuted`, pause/resume/drain events), grouped into one cascade by transaction and
  ordered by depth then log index. The source project is the trigger's upstream.
- **Preview:** built from the steps `BlastRadiusPanel` already reads from the contract's `preview`.

Lives in `web/src/lib/cascade.ts`, unit tested with synthetic graphs of different shapes
(chain, fan-out, diamond, empty, skipped steps).

### Timeline

`useCascadePlayer(cascade)` schedules the steps: each depth level starts ~550 ms after the previous
one; steps within a level start together. It exposes the current time, the active step per node and
edge, the running ETH total, and `play()` / `stop()`. Total playback is capped (~6 s) by compressing
the per-level gap for deep cascades.

### Visual beats (all driven by the step list)

1. **Shockwave:** an expanding ring from the source project node (two rings, 900 ms).
2. **Flow particles:** along each edge parent → child at the step's start. Particle count and stroke
   width scale with `amountWei` (log scale, clamped 2–8 particles, 2–5 px).
   Colour by kind: amber = opened bounty, green = paid, red/coral = paused/drained, grey = skipped.
3. **Node fire:** when particles arrive, the node ripples, lifts (scale 1.04, stronger shadow) and its
   status badge flips with a short flip animation. Skipped nodes shake once and dim.
4. **Escrow drain:** commitment nodes get a thin escrow bar; it animates from before to after.
5. **ETH counter:** a pill in the graph corner counts up to `totalWei`
   ("1.65 ETH moved · 4 payouts"), then holds for 3 s.
6. **2.5D tilt:** during playback the canvas wrapper animates to `perspective(1400px) rotateX(18deg)`
   with a slight scale-down, and back to flat when done. Node shadows deepen with depth level.
7. **Presenter camera + captions:** React Flow `setCenter` eases toward the current depth level;
   a caption bar shows one line per step, e.g. "lib-a ships a Critical release → project-b's
   1 ETH migration bounty opens". Captions come from the existing `describe` helpers where possible.

### Triggers

- **Live:** automatically when a new cascade arrives through activity events.
- **Preview:** a "Play cascade" button in the Blast Radius panel plays the current preview as a
  dry run (badge "Dry run" in the caption bar).
- **Replay:** the counter pill has a replay button for the last cascade.

### Accessibility

- Reduced motion: no tilt, no particles or camera moves; nodes change state with a fade, captions
  and the counter still appear.
- Captions are an `aria-live="polite"` region, so screen reader users hear the cascade.
- Animation never blocks clicks; the explainer bubble and table keep working.

## Left to the builder

- Exact easing curves, particle rendering (SVG `animateMotion` vs. canvas overlay) and how the
  escrow bar is drawn, within the beats above.
- Caption wording per step kind.
- How live events are grouped when two cascades overlap (simplest: queue them).

## Verification

- Unit tests for `cascade.ts` (shapes above) and the timeline scheduling.
- Visual check in the browser: preview playback and a live "Publish critical release", light and
  dark, desktop and phone, with reduced motion on.
- Existing tests, typecheck and build stay green.
