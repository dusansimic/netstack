import type { LogicalLinkKind } from "@netstack/format";

/** Id of the node-level handle used to draw and create logical links. */
export const LOGICAL_HANDLE = "__logical";

export interface LogicalStyle {
  color: string;
  /** SVG `stroke-dasharray`. Logical links are always dashed (cables are solid). */
  dash: string;
}

export const LOGICAL_KINDS: readonly Exclude<LogicalLinkKind, `x-${string}`>[] = [
  "vpn",
  "tunnel",
  "lag",
  "stack",
  "ha",
  "wireless",
  "routing",
  "vlan-trunk",
  "custom",
];

const STYLES: Record<string, LogicalStyle> = {
  vpn: { color: "#f472b6", dash: "8 5" },
  tunnel: { color: "#fb923c", dash: "8 5" },
  lag: { color: "#a78bfa", dash: "8 5" },
  stack: { color: "#a78bfa", dash: "8 5" },
  ha: { color: "#4ade80", dash: "8 5" },
  wireless: { color: "#60a5fa", dash: "2 5" },
  routing: { color: "#2dd4bf", dash: "8 5" },
  "vlan-trunk": { color: "#fbbf24", dash: "8 5" },
};
const FALLBACK: LogicalStyle = { color: "#a1a1aa", dash: "8 5" };

/** Stroke color and dash pattern for a logical link kind (`custom` and `x-*` are zinc). */
export function logicalStyle(kind: string): LogicalStyle {
  return STYLES[kind] ?? FALLBACK;
}
