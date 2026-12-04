import { BaseEdge, getSmoothStepPath, type EdgeProps } from "@xyflow/react";
import { useReducedMotion } from "framer-motion";
import type { PulseEdgeData } from "@/lib/graph";

/**
 * An edge that sends a glowing dot from its source to its target when `pulseKey` changes,
 * so a cascade is seen travelling from parent to child. Reduced-motion users get a static
 * highlight instead of movement.
 */
export function PulseEdge(props: EdgeProps) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, label, labelStyle, labelBgStyle } = props;
  const data = (props.data ?? {}) as PulseEdgeData;
  const reduce = useReducedMotion();
  const [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 14 });
  const pulsing = data.pulseKey !== undefined;

  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        style={{ ...style, ...(pulsing ? { stroke: "var(--color-cyan)", strokeWidth: 3, opacity: 1 } : {}) }}
      />
      {label ? (
        <g transform={`translate(${labelX}, ${labelY})`} aria-hidden>
          <rect x={-46} y={-9} width={92} height={18} rx={9} style={labelBgStyle} />
          <text textAnchor="middle" dominantBaseline="central" style={labelStyle}>
            {label}
          </text>
        </g>
      ) : null}
      {pulsing && !reduce ? (
        <circle key={data.pulseKey} r={6} style={{ fill: "var(--color-amber)" }} opacity={0}>
          <animateMotion dur="0.9s" begin={`${(data.delayMs ?? 0) / 1000}s`} fill="freeze" path={path} />
          <animate attributeName="opacity" values="0;1;1;0" dur="0.9s" begin={`${(data.delayMs ?? 0) / 1000}s`} fill="freeze" />
        </circle>
      ) : null}
    </>
  );
}
