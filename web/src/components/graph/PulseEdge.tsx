import { BaseEdge, getSmoothStepPath, type EdgeProps } from "@xyflow/react";
import { useEffect, useRef } from "react";
import type { PulseEdgeData } from "@/lib/graph";
import { usePrefersReducedMotion } from "@/lib/motion";

interface EdgeParticles {
  /** Changes on every playback, so the particles run again. */
  key: number;
  delayMs: number;
  count: number;
  width: number;
  color: string;
  /** Seconds to cross the edge. */
  travelS?: number;
  /** Run from target to source, for a signal travelling up the graph. */
  reverse?: boolean;
  /** Fade the trail once the burst has passed (a signal), instead of leaving it lit (money moved). */
  fadeOut?: boolean;
}

const TRAVEL_S = 1.3;
const STAGGER_S = 0.14;

const CORNER_RADIUS = 14;
const PULSE_DOT_S = 0.9;
/** Seconds the trail stays visible after the burst: longer for a fading signal than for money. */
const TRAIL_TAIL_S = { fade: 0.9, stay: 0.3 } as const;

/** The edge's label pill, centred on the path. */
function EdgeLabel({
  x,
  y,
  label,
  labelStyle,
  labelBgStyle,
}: {
  x: number;
  y: number;
  label: EdgeProps["label"];
  labelStyle: EdgeProps["labelStyle"];
  labelBgStyle: EdgeProps["labelBgStyle"];
}) {
  if (!label) return null;
  return (
    <g transform={`translate(${x}, ${y})`} aria-hidden>
      <rect x={-46} y={-9} width={92} height={18} rx={9} style={labelBgStyle} />
      <text textAnchor="middle" dominantBaseline="central" style={labelStyle}>
        {label}
      </text>
    </g>
  );
}

/** A single amber dot running along the edge: the live pulse when a commitment fires. */
function PulseDot({ path, pulseKey, delayMs }: { path: string; pulseKey?: number; delayMs: number }) {
  if (pulseKey === undefined) return null;
  const begin = `${delayMs / 1000}s`;
  const dur = `${PULSE_DOT_S}s`;
  return (
    <circle key={pulseKey} r={6} style={{ fill: "var(--color-amber)" }} opacity={0}>
      <animateMotion dur={dur} begin={begin} fill="freeze" path={path} />
      <animate attributeName="opacity" values="0;1;1;0" dur={dur} begin={begin} fill="freeze" />
    </circle>
  );
}

const PULSING_STYLE = { stroke: "var(--color-cyan)", strokeWidth: 3, opacity: 1 } as const;

/**
 * An edge that can carry money: during a cascade, a burst of glowing particles runs from parent to
 * child. More particles and a thicker trail mean more ETH. Reduced-motion users get a static glow.
 */
export function PulseEdge(props: EdgeProps) {
  const data = (props.data ?? {}) as PulseEdgeData & { particles?: EdgeParticles };
  const reduce = !!usePrefersReducedMotion();
  const [path, labelX, labelY] = getSmoothStepPath({ ...props, borderRadius: CORNER_RADIUS });
  const p = data.particles;
  const pulsing = data.pulseKey !== undefined;

  return (
    <>
      <BaseEdge id={props.id} path={path} style={pulsing ? { ...props.style, ...PULSING_STYLE } : props.style} />
      {p && <Burst path={path} particles={p} reduce={reduce} />}
      <EdgeLabel
        x={labelX}
        y={labelY}
        label={props.label}
        labelStyle={props.labelStyle}
        labelBgStyle={props.labelBgStyle}
      />
      {/* The plain pulse shows only when no burst is drawing the same path. */}
      {!reduce && !p && <PulseDot path={path} pulseKey={data.pulseKey} delayMs={data.delayMs ?? 0} />}
    </>
  );
}

/** One particle of a burst: it runs the path (forwards or back) and fades in and out. */
function Particle({ path, p, index, travel }: { path: string; p: EdgeParticles; index: number; travel: number }) {
  const delay = p.delayMs + index * STAGGER_S * 1000;
  return (
    <circle
      r={p.width * 0.9 + (index === 0 ? 1.5 : 0)}
      fill={p.color}
      opacity={0}
      style={{ filter: `drop-shadow(0 0 6px ${p.color})` }}
    >
      <animateMotion
        dur={`${travel}s`}
        begin="indefinite"
        fill="freeze"
        path={path}
        keyPoints={p.reverse ? "1;0" : "0;1"}
        keyTimes="0;1"
        calcMode="spline"
        keySplines="0.4 0 0.2 1"
        data-delay={delay}
      />
      <animate
        attributeName="opacity"
        values="0;1;1;0"
        dur={`${travel}s`}
        begin="indefinite"
        fill="freeze"
        data-delay={delay}
      />
    </circle>
  );
}

/** The trail lights up as the burst passes and stays lit for the rest of the cascade (or fades, for a signal). */
function Trail({ path, p, travel, reduce }: { path: string; p: EdgeParticles; travel: number; reduce: boolean }) {
  return (
    <path
      d={path}
      fill="none"
      stroke={p.color}
      strokeWidth={p.width}
      strokeLinecap="round"
      opacity={reduce ? 0.6 : 0}
      style={{ filter: `drop-shadow(0 0 4px ${p.color})` }}
    >
      {!reduce && (
        <animate
          attributeName="opacity"
          values={p.fadeOut ? "0;0.9;0" : "0;0.85;0.55"}
          dur={`${travel + (p.fadeOut ? TRAIL_TAIL_S.fade : TRAIL_TAIL_S.stay)}s`}
          begin="indefinite"
          fill="freeze"
          data-delay={p.delayMs}
        />
      )}
    </path>
  );
}

/**
 * SVG `begin` times count from page load, so a burst added later would start in its finished state.
 * Each animation waits for an explicit `beginElement()` instead, fired after the step's delay.
 */
function Burst({ path, particles: p, reduce }: { path: string; particles: EdgeParticles; reduce: boolean }) {
  const group = useRef<SVGGElement>(null);
  const travel = p.travelS ?? TRAVEL_S;
  useEffect(() => {
    const animations = [...(group.current?.querySelectorAll<SVGAnimationElement>("animate, animateMotion") ?? [])];
    const timers = animations.map((a) => setTimeout(() => a.beginElement(), Number(a.dataset.delay ?? 0)));
    return () => timers.forEach(clearTimeout);
  }, [p.key]);

  // Reduced motion: money that moved keeps a static lit trail; a passing signal shows nothing.
  if (reduce && p.fadeOut) return null;

  return (
    <g ref={group} aria-hidden>
      <Trail path={path} p={p} travel={travel} reduce={reduce} />
      {!reduce &&
        Array.from({ length: p.count }, (_, i) => <Particle key={i} path={path} p={p} index={i} travel={travel} />)}
    </g>
  );
}
