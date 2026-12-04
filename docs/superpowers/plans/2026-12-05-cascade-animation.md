# Cascade Animation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Animate any cascade on the dependency graph as a readable chain reaction, from live events or a dry-run preview.

**Architecture:** A pure `lib/cascade.ts` turns preview steps or activity events into one `Cascade`. A `useCascadePlayer` hook schedules it by depth. The graph reads the player's state: edges render particles, nodes fire, an overlay draws the shockwave, counter and captions, and the canvas tilts in 2.5D.

**Tech Stack:** React 18, @xyflow/react 12, framer-motion 11, Tailwind 4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-cascade-animation-design.md`

## Global Constraints

- No new dependencies.
- Nothing hard-coded to a project name, count or layout.
- Level gap 550 ms; total playback capped at 6 000 ms by compressing the gap.
- Tilt: `perspective(1400px) rotateX(18deg)` while playing.
- Particles 2–8 per edge, stroke 2–5 px, log scale of the amount.
- Colours: amber opened, green paid, coral paused/drained, grey skipped (theme tokens).
- Reduced motion: no tilt, particles or camera; captions and counter still shown.

## Review Focus

- Empty preview (no steps) must not play or show a counter. Test in Task 1.
- A cascade whose commitment is missing from the ecosystem (stale data) must skip that step, not crash. Test in Task 1.
- Two live cascades close together play one after another, not interleaved. Covered by the player's queue in Task 2.
- Deep cascades (10+ levels) stay within 6 s. Test in Task 2.
- Events older than the live window never replay on page load. Test in Task 1.

---

### Task 1: Cascade model (`web/src/lib/cascade.ts`)

**Produces:** `CascadeStep`, `Cascade` (as in the spec), `cascadeFromPreview(steps, eco, sourceProjectId): Cascade | null`, `cascadeFromActivity(entries, eco, now, windowMs = 6000): Cascade | null`.

- [ ] Tests in `cascade.test.ts`: chain, fan-out, diamond shapes keep depth order; skipped steps kept with kind `skipped`; empty input → `null`; unknown commitment ids dropped; activity older than the window → `null`; `totalWei` sums only `paid` steps.
- [ ] Implement; parent of a step is the commitment's `parentId` when it is itself in the cascade, else `null`.
- [ ] `npx vitest run src/lib/cascade.test.ts` passes.

### Task 2: Player (`web/src/hooks/cascadePlayer.ts`)

**Consumes:** `Cascade`. **Produces:** `useCascadePlayer(): { play(c: Cascade): void; state: PlayerState | null }`, `scheduleCascade(c): { startMs: Map<number, number>; durationMs: number }`.

- [ ] Tests: start times grouped by depth at 550 ms; 12 levels compress to ≤ 6 000 ms total; queueing plays the second cascade after the first.
- [ ] Implement with `requestAnimationFrame`; `PlayerState` holds cascade, elapsed ms, `startMs`, `firedIds`, `movedWei`.

### Task 3: Graph visuals

**Consumes:** `PlayerState`.

- [ ] `PulseEdge`: particles from parent to child at the child's start time, count/width from amount, colour from kind.
- [ ] Nodes: fire ripple + lift + badge flip when fired; skipped shake and dim; escrow bar on commitment nodes.
- [ ] `CascadeOverlay.tsx`: shockwave on the source node, ETH counter pill with replay, captions (`aria-live="polite"`), "Dry run" badge in preview mode.
- [ ] `EcosystemGraph`: 2.5D tilt wrapper while playing; `setCenter` follows the current level; reduced-motion skips both.

### Task 4: Triggers

- [ ] Live: `App` builds `cascadeFromActivity` from new activity and calls `play`.
- [ ] Preview: "Play cascade" button in `BlastRadiusPanel` calls `onPlay(cascadeFromPreview(...))`.
- [ ] Verify in the browser (preview and live, light/dark, desktop/phone, reduced motion); `npm test`, typecheck and build green.
