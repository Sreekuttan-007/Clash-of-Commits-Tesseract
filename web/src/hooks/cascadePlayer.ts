import { useCallback, useEffect, useRef, useState } from "react";
import type { Cascade } from "@/lib/cascade";

export const LEVEL_GAP_MS = 1_150;
export const MAX_PLAYBACK_MS = 12_000;
/** Time for the last level's particles to land and nodes to settle. */
export const TAIL_MS = 2_000;
/** How long particles take to travel one edge; nodes fire when they arrive. */
export const TRAVEL_MS = 1_300;
/** How long the result (counter, tilt) holds after the last step. */
export const HOLD_MS = 3_000;
/** How long the finished result stays on screen before the graph returns to normal. */
export const RESULT_MS = 8_000;

export interface Schedule {
  /** Start time of each step, same order as `cascade.steps`. */
  startMs: number[];
  /** When the last step has settled. */
  durationMs: number;
  levels: number;
}

/**
 * Consecutive steps at the same depth form one level and start together; each level starts one
 * gap after the previous. Deep cascades shrink the gap so the whole thing stays under the cap.
 */
export function scheduleCascade(cascade: Cascade): Schedule {
  const levelOf: number[] = [];
  let level = 0;
  cascade.steps.forEach((s, i) => {
    if (i > 0 && s.depth !== cascade.steps[i - 1]!.depth) level++;
    levelOf.push(level);
  });
  const levels = level + 1;
  const gap = Math.min(LEVEL_GAP_MS, (MAX_PLAYBACK_MS - TAIL_MS) / Math.max(levels, 1));
  return {
    startMs: levelOf.map((l) => Math.round(l * gap)),
    durationMs: Math.round((levels - 1) * gap + TAIL_MS),
    levels,
  };
}

export interface PlayerState {
  /** Changes on every play, so animations restart. */
  key: number;
  cascade: Cascade;
  schedule: Schedule;
  /** `performance.now()` when playback began. */
  startedAt: number;
}

/** Plays cascades one at a time; a cascade that arrives mid-play waits its turn. */
export function useCascadePlayer() {
  const [state, setState] = useState<PlayerState | null>(null);
  const queue = useRef<Cascade[]>([]);
  const busy = useRef(false);

  const start = useCallback((cascade: Cascade) => {
    busy.current = true;
    setState({ key: Date.now(), cascade, schedule: scheduleCascade(cascade), startedAt: performance.now() });
  }, []);

  const play = useCallback(
    (cascade: Cascade) => {
      if (busy.current) queue.current.push(cascade);
      else start(cascade);
    },
    [start],
  );

  // Replay restarts the cascade on screen at once, even mid-playback.
  const replay = useCallback(() => {
    if (state) start(state.cascade);
  }, [state, start]);

  // When a cascade has played and held, start the next one or leave the result on screen.
  useEffect(() => {
    if (!state) return;
    let clear: ReturnType<typeof setTimeout> | undefined;
    const id = setTimeout(() => {
      busy.current = false;
      const next = queue.current.shift();
      if (next) start(next);
      // Leave the result up for a while, with its replay button, then return to the plain graph.
      else clear = setTimeout(() => setState(null), RESULT_MS);
    }, state.schedule.durationMs + HOLD_MS);
    return () => {
      clearTimeout(id);
      if (clear) clearTimeout(clear);
    };
  }, [state, start]);

  const dismiss = useCallback(() => {
    queue.current = [];
    busy.current = false;
    setState(null);
  }, []);

  return { state, play, replay, dismiss };
}
