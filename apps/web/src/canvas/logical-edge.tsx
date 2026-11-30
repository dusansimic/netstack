import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
} from "@xyflow/react";
import { memo, useState } from "react";
import type { LogicalFlowEdge } from "@/store";

function LogicalEdgeImpl({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<LogicalFlowEdge>) {
  const [hover, setHover] = useState(false);
  if (!data) return null;
  const geometry = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition };
  const [path, labelX, labelY] =
    data.routing === "straight"
      ? getStraightPath(geometry)
      : data.routing === "smoothstep"
        ? getSmoothStepPath({ ...geometry, borderRadius: 6 })
        : getBezierPath(geometry);
  const active = hover || selected;
  return (
    <g
      data-testid={`logical-edge-${id}`}
      data-kind={data.kind}
      data-selected={!!selected}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={16}
        style={{
          stroke: data.color,
          strokeWidth: active ? 3.5 : 2,
          strokeDasharray: data.dash,
          opacity: active ? 1 : 0.85,
        }}
      />
      {active && (
        <EdgeLabelRenderer>
          <div
            className="ns-edge-label nodrag nopan"
            data-testid={`logical-label-${id}`}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              borderColor: data.color,
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}

export const LogicalEdge = memo(LogicalEdgeImpl);
