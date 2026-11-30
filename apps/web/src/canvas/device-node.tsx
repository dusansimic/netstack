import {
  Handle,
  type NodeProps,
  Position,
  useUpdateNodeInternals,
  useViewportStore,
} from "@xyflow/react";
import { memo, useEffect, useRef } from "react";
import { type DeviceFlowNode, editorStore, useEditorStore } from "@/store";
import { categoryIcon, categoryLabel } from "./category-icon";
import type { PortPlacement } from "./faceplate";
import { LOGICAL_HANDLE } from "./logical-style";

/** Below this zoom devices render as icon + name only. */
export const LOD_ZOOM = 0.4;

function hoverHandler(deviceId: string) {
  return (e: React.PointerEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-port-id]");
    const { setHoverPort, ui } = editorStore.getState();
    if (!target) {
      if (ui.hoverPort) setHoverPort(null);
      return;
    }
    const portId = target.dataset.portId ?? "";
    if (
      ui.hoverPort?.portId === portId &&
      ui.hoverPort.deviceId === deviceId &&
      e.type === "pointerover"
    )
      return;
    setHoverPort({ deviceId, portId, x: e.clientX, y: e.clientY });
  };
}

function PortHandle({
  deviceId,
  placement,
  linked,
  poe,
  lod,
  connectable,
}: {
  deviceId: string;
  placement: PortPlacement;
  linked: boolean;
  poe: string | undefined;
  lod: boolean;
  /** False while connecting logical links: ports are then neither start nor end of a drag. */
  connectable: boolean;
}) {
  const { portId, cx, cy, w, h, shape, side } = placement;
  return (
    <Handle
      id={portId}
      type="source"
      isConnectableStart={connectable}
      isConnectableEnd={connectable}
      position={side === "top" ? Position.Top : Position.Bottom}
      className="ns-port"
      data-testid={`port-${deviceId}-${portId}`}
      data-port-id={portId}
      data-shape={shape}
      data-linked={linked}
      data-poe={poe}
      data-lod={lod}
      data-connectable={connectable}
      style={{
        left: cx,
        top: cy,
        width: w,
        height: h,
        right: "auto",
        bottom: "auto",
        transform: "translate(-50%, -50%)",
      }}
    />
  );
}

/**
 * Node-level handle for logical links: a dot on the right border of the header. Always mounted
 * (logical edges need its bounds) but only visible and usable in logical connection mode.
 */
function LogicalHandle({ deviceId, active }: { deviceId: string; active: boolean }) {
  return (
    <Handle
      id={LOGICAL_HANDLE}
      type="source"
      position={Position.Right}
      isConnectableStart={active}
      isConnectableEnd={active}
      className="ns-logical-handle"
      data-testid={`logical-handle-${deviceId}`}
      data-active={active}
      style={{ right: 0, top: 15, left: "auto", bottom: "auto" }}
    />
  );
}

function DeviceNodeImpl({ id, data, selected }: NodeProps<DeviceFlowNode>) {
  const { device, display, faceplate, linked, sized } = data;
  const zoomedOut = useViewportStore((s) => s.transform[2] < LOD_ZOOM);
  const simple = zoomedOut || display === "icon";
  const logicalMode = useEditorStore((s) => s.ui.connectionMode === "logical");
  const updateNodeInternals = useUpdateNodeInternals();

  // The set of handles changes when crossing the LOD threshold; make React Flow re-measure.
  // Not on mount: React Flow measures new nodes itself (and per-node calls are O(n^2) overall).
  const previousSimple = useRef(simple);
  useEffect(() => {
    if (previousSimple.current === simple) return;
    previousSimple.current = simple;
    updateNodeInternals(id);
  }, [simple, id, updateNodeInternals]);

  const Icon = categoryIcon(device.category);
  const portById = new Map(device.ports.map((p) => [p.id, p]));
  const placements = simple ? faceplate.ports.filter((p) => linked[p.portId]) : faceplate.ports;

  return (
    <div
      className="ns-node"
      data-testid={`device-node-${id}`}
      data-category={device.category}
      data-selected={!!selected}
      data-simple={simple}
      style={
        sized
          ? { width: "100%", height: "100%" }
          : { width: faceplate.width, height: faceplate.height, position: "relative" }
      }
      onPointerOver={hoverHandler(id)}
      onPointerMove={hoverHandler(id)}
      onPointerOut={(e) => {
        if ((e.target as HTMLElement).closest("[data-port-id]"))
          editorStore.getState().setHoverPort(null);
      }}
    >
      <div className="ns-node-header">
        <Icon size={simple ? 16 : 14} aria-hidden className="shrink-0" />
        <span className="ns-name">{device.name}</span>
        {!simple && display === "faceplate" && (
          <span className="ns-cat">{categoryLabel(device.category)}</span>
        )}
      </div>
      {!simple &&
        faceplate.bands.length > 1 &&
        faceplate.bands.map((b) => (
          <span key={b.face} className="ns-band-label" style={{ top: b.top + 2 }}>
            {b.face}
          </span>
        ))}
      {placements.map((p) => (
        <PortHandle
          key={p.portId}
          deviceId={id}
          placement={p}
          linked={!!linked[p.portId]}
          poe={portById.get(p.portId)?.poe?.role}
          lod={simple}
          connectable={!logicalMode}
        />
      ))}
      <LogicalHandle deviceId={id} active={logicalMode} />
    </div>
  );
}

export const DeviceNode = memo(DeviceNodeImpl);
