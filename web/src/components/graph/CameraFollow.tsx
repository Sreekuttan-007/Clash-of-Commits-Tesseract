import { useReactFlow, type InternalNode } from "@xyflow/react";
import { useEffect } from "react";
import type { PlayerState } from "@/hooks/cascadePlayer";

/** The camera eases toward a level this long after it fires, and frames everything after the cascade. */
const FOLLOW_DELAY_MS = 200;
const PAN_MS = 600;
const FRAME_DELAY_MS = 500;
const FRAME_MS = 800;
const FRAME_PADDING = 0.08;

/** Node ids grouped by the moment their cascade step fires. */
function levelsOf({ cascade, schedule }: PlayerState): Map<number, Set<string>> {
  const levels = new Map<number, Set<string>>();
  cascade.steps.forEach((s, i) => {
    const at = schedule.startMs[i] ?? 0;
    levels.set(at, (levels.get(at) ?? new Set()).add(`c:${s.commitmentId}`));
  });
  return levels;
}

/** The centre point of a set of measured nodes. */
function centreOf(boxes: readonly InternalNode[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const n of boxes) {
    x += n.internals.positionAbsolute.x + (n.measured.width ?? 0) / 2;
    y += n.internals.positionAbsolute.y + (n.measured.height ?? 0) / 2;
  }
  return { x: x / boxes.length, y: y / boxes.length };
}

/** Presenter camera: eases toward each level of the cascade as it fires, then frames the whole graph. */
export function CameraFollow({ playback }: { playback: PlayerState }) {
  const flow = useReactFlow();
  useEffect(() => {
    const panTo = (ids: Set<string>) => {
      const boxes = [...ids].map((id) => flow.getInternalNode(id)).filter((n) => n !== undefined);
      if (boxes.length === 0) return;
      const { x, y } = centreOf(boxes);
      // Pan only: the zoom stays where it is, so nothing important leaves the frame.
      void flow.setCenter(x, y, { zoom: flow.getZoom(), duration: PAN_MS });
    };
    const timers = [...levelsOf(playback)].map(([at, ids]) => setTimeout(() => panTo(ids), at + FOLLOW_DELAY_MS));
    const frameAll = () => void flow.fitView({ padding: FRAME_PADDING, duration: FRAME_MS });
    timers.push(setTimeout(frameAll, playback.schedule.durationMs + FRAME_DELAY_MS));
    return () => timers.forEach(clearTimeout);
  }, [playback, flow]);
  return null;
}
