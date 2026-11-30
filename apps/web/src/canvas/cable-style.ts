import type { Cable, Link, Port } from "@netstack/format";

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
