import { useConnectionStore } from "@xyflow/react";
import { indexDocument, portKey, useEditorStore } from "@/store";
import { formatSpeed } from "./cable-style";

/** Single tooltip for every port, driven by `ui.hoverPort` (cheaper than one tooltip per port). */
export function PortTooltip() {
  const hover = useEditorStore((s) => s.ui.hoverPort);
  const connecting = useConnectionStore((s) => s.connection.inProgress);
  const doc = useEditorStore((s) => s.doc);
  if (!hover || connecting) return null;
  const index = indexDocument(doc);
  const device = index.devices.get(hover.deviceId);
  const port = index.ports.get(portKey(hover.deviceId, hover.portId));
  if (!device || !port) return null;
  const peer = index.linked.get(hover.deviceId)?.[hover.portId];
  const speeds = port.speedsMbps?.length ? port.speedsMbps.map(formatSpeed).join(" / ") : undefined;
  return (
    <div
      className="ns-port-tooltip"
      role="tooltip"
      data-testid="port-tooltip"
      style={{ left: hover.x + 14, top: hover.y + 14 }}
    >
      <div>
        <strong>{device.name}</strong> · {port.name}
        {port.label ? ` (${port.label})` : ""}
      </div>
      <div>
        {port.connector}
        {port.medium ? ` · ${port.medium}` : ""}
        {port.role ? ` · ${port.role}` : ""}
      </div>
      {speeds && <div>{speeds}</div>}
      {port.poe && (
        <div>
          PoE {port.poe.role.toUpperCase()}
          {port.poe.standard ? ` ${port.poe.standard}` : ""}
          {port.poe.budgetW ? ` · ${port.poe.budgetW} W` : ""}
        </div>
      )}
      <div>{peer ? `↔ ${peer.peerLabel}` : "free"}</div>
    </div>
  );
}
