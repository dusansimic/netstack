import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
} from "@xyflow/react";
import { memo, useState } from "react";
import type { CableFlowEdge } from "@/store";
import { useVlanStyle } from "./vlan-style";

function CableEdgeImpl({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<CableFlowEdge>) {
  const [hover, setHover] = useState(false);
  const vlan = useVlanStyle(data?.linkId ?? id);
  if (!data) return null;
  const geometry = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition };
  const [path, labelX, labelY] =
    data.routing === "straight"
      ? getStraightPath(geometry)
      : data.routing === "bezier"
        ? getBezierPath(geometry)
        : getSmoothStepPath({ ...geometry, borderRadius: 6 });
  const active = hover || selected;
  const stroke = vlan?.color ?? data.color;
  return (
    <g
      data-testid={`cable-edge-${id}`}
      data-selected={!!selected}
      data-stroke={stroke}
      data-vlan={vlan?.kind}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={16}
        style={{
          stroke,
          ...(vlan?.dash ? { strokeDasharray: vlan.dash } : {}),
          strokeWidth: active ? data.width + 1.5 : data.width,
          opacity: active ? 1 : 0.85,
        }}
      />
      {active && (
        <EdgeLabelRenderer>
          <div
            className="ns-edge-label nodrag nopan"
            data-testid={`cable-label-${id}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}

export const CableEdge = memo(CableEdgeImpl);
