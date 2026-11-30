import type { Cable, Device, Link, Network, Port } from "@netstack/format";
import { NETWORK_COLORS } from "@/editor/networks/model";

/** Edge color: the cable's jacket color when set, else per medium; unknown falls back to light grey. */
export const CABLE_COLORS: Record<string, string> = {
  copper: "#f59e0b",
  "fiber-sm": "#facc15",
  "fiber-mm": "#22d3ee",
  dac: "#9ca3af",
  aoc: "#a78bfa",
  console: "#84cc16",
};
export const UNKNOWN_CABLE_COLOR = "#e5e7eb";

export function cableColor(cable: Cable | undefined): string {
  if (!cable) return UNKNOWN_CABLE_COLOR;
  return cable.color ?? CABLE_COLORS[cable.medium] ?? UNKNOWN_CABLE_COLOR;
}

/** Stroke width by speed tier (Mbps). */
export function strokeWidthForSpeed(mbps: number | undefined): number {
  if (!mbps || mbps <= 100) return 1.25;
  if (mbps <= 1000) return 1.75;
  if (mbps <= 5000) return 2.5;
  if (mbps < 40000) return 3.25;
  return 4.5;
}

const topSpeed = (port: Port | undefined) => Math.max(0, ...(port?.speedsMbps ?? []));

/** Negotiated speed when known, else the best speed both ends support. */
export function linkSpeedMbps(
  link: Link,
  a: Port | undefined,
  b: Port | undefined,
): number | undefined {
  if (link.negotiatedSpeedMbps) return link.negotiatedSpeedMbps;
  const sa = topSpeed(a);
  const sb = topSpeed(b);
  const s = sa && sb ? Math.min(sa, sb) : Math.max(sa, sb);
  return s || undefined;
}

export function formatSpeed(mbps: number): string {
  return mbps >= 1000 ? `${mbps / 1000} Gbps` : `${mbps} Mbps`;
}

/** Cable defaults inferred from the two port connectors. `undefined` = leave the cable unspecified. */
export function inferCable(a: Port, b: Port): Cable | undefined {
  const cage = (c: string) => c.startsWith("sfp") || c.startsWith("qsfp");
  if (a.connector === "rj45" && b.connector === "rj45")
    return { medium: "copper", category: "cat6" };
  if (cage(a.connector) && cage(b.connector)) return { medium: "dac" };
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Coloring cables by VLAN (view option)

/** Color of trunk cables (tagged VLANs on a port): neutral, drawn dashed. */
export const TRUNK_CABLE_COLOR = "#d4d4d8";

/** Color of each network: its own, else a preset picked by its position in the document. */
export function networkColors(
  networks: readonly Pick<Network, "id" | "color">[],
): Map<string, string> {
  return new Map(
    networks.map((n, i) => [
      n.id,
      n.color ?? NETWORK_COLORS[i % NETWORK_COLORS.length] ?? "#38bdf8",
    ]),
  );
}

export interface VlanCableStyle {
  /** `access`: both ends untagged in the same network. `trunk`: a port carries tagged VLANs. */
  kind: "access" | "trunk";
  color: string;
  /** SVG stroke-dasharray for trunk cables. */
  dash?: string;
  /** Network of an access cable. */
  networkId?: string;
}

/**
 * How a cable looks with "Color cables by VLAN" on, or undefined to keep the medium color:
 * - a port at either end carries tagged VLANs: trunk (neutral, dashed);
 * - both ends have the same untagged network: that network's color;
 * - anything else (no VLANs, different or one-sided untagged networks): unchanged.
 */
export function vlanCableStyle(
  a: Pick<Port, "vlan"> | undefined,
  b: Pick<Port, "vlan"> | undefined,
  colors: ReadonlyMap<string, string>,
): VlanCableStyle | undefined {
  if (a?.vlan?.taggedNetworkIds?.length || b?.vlan?.taggedNetworkIds?.length) {
    return { kind: "trunk", color: TRUNK_CABLE_COLOR, dash: "8 4" };
  }
  const ua = a?.vlan?.untaggedNetworkId;
  const ub = b?.vlan?.untaggedNetworkId;
  if (ua && ua === ub) {
    const color = colors.get(ua);
    if (color) return { kind: "access", color, networkId: ua };
  }
  return undefined;
}

/** Styles of all cables that get one (see {@link vlanCableStyle}), by link id. */
export function vlanCableStyles(doc: {
  devices: readonly Device[];
  links: readonly Link[];
  networks: readonly Network[];
}): Map<string, VlanCableStyle> {
  const colors = networkColors(doc.networks);
  const ports = new Map<string, Port>();
  for (const d of doc.devices) for (const p of d.ports) ports.set(`${d.id}\0${p.id}`, p);
  const out = new Map<string, VlanCableStyle>();
  for (const l of doc.links) {
    const style = vlanCableStyle(
      ports.get(`${l.a.deviceId}\0${l.a.portId}`),
      ports.get(`${l.b.deviceId}\0${l.b.portId}`),
      colors,
    );
    if (style) out.set(l.id, style);
  }
  return out;
}
