import { Panel } from "@xyflow/react";
import { createContext, useContext, useMemo } from "react";
import { useEditorStore } from "@/store";
import {
  networkColors,
  TRUNK_CABLE_COLOR,
  type VlanCableStyle,
  vlanCableStyles,
} from "./cable-style";

const NO_STYLES: ReadonlyMap<string, VlanCableStyle> = new Map();
const VlanStylesContext = createContext<ReadonlyMap<string, VlanCableStyle>>(NO_STYLES);

/** Styles of the cables while "Color cables by VLAN" is on (none otherwise); provide above the flow. */
export function VlanStylesProvider({ children }: { children: React.ReactNode }) {
  const on = useEditorStore((s) => s.ui.vlanColors);
  const devices = useEditorStore((s) => s.doc.devices);
  const links = useEditorStore((s) => s.doc.links);
  const networks = useEditorStore((s) => s.doc.networks);
  const styles = useMemo(
    () => (on ? vlanCableStyles({ devices, links, networks }) : NO_STYLES),
    [on, devices, links, networks],
  );
  return <VlanStylesContext.Provider value={styles}>{children}</VlanStylesContext.Provider>;
}

/** The VLAN style of a cable, or undefined (option off, or the cable keeps its medium color). */
export const useVlanStyle = (linkId: string): VlanCableStyle | undefined =>
  useContext(VlanStylesContext).get(linkId);

/** Corner legend with the network colors, shown while VLAN coloring is on. */
export function VlanLegend() {
  const on = useEditorStore((s) => s.ui.vlanColors);
  const networks = useEditorStore((s) => s.doc.networks);
  if (!on) return null;
  const colors = networkColors(networks);
  return (
    <Panel position="top-right">
      <div
        className="max-h-60 min-w-36 space-y-1 overflow-y-auto rounded-md border bg-popover/90 px-2.5 py-2 text-xs text-popover-foreground shadow-md"
        data-testid="vlan-legend"
      >
        <div className="font-medium">VLANs</div>
        {networks.length === 0 && <div className="text-muted-foreground">No networks yet</div>}
        {networks.map((n) => (
          <div key={n.id} className="flex items-center gap-2" data-testid="vlan-legend-item">
            <span
              className="inline-block h-0.5 w-5 rounded"
              style={{ backgroundColor: colors.get(n.id) }}
              aria-hidden
            />
            <span className="truncate">
              {n.name}
              {n.vlanId !== undefined && ` (${n.vlanId})`}
            </span>
          </div>
        ))}
        <div className="flex items-center gap-2 border-t pt-1">
          <svg width="20" height="2" aria-hidden>
            <line
              x1="0"
              y1="1"
              x2="20"
              y2="1"
              stroke={TRUNK_CABLE_COLOR}
              strokeWidth="2"
              strokeDasharray="5 3"
            />
          </svg>
          <span>Trunk (tagged VLANs)</span>
        </div>
      </div>
    </Panel>
  );
}
