import type { Connector, PoeSpec, PortMedium } from "@netstack/format";

export interface Mapped {
  connector: Connector;
  medium?: PortMedium;
  speedsMbps?: number[];
}

/** NetBox interface type to connector, medium and default speeds (plan 5.1, 5.2). Defaults only. */
const INTERFACE_TYPES: Record<string, Mapped> = {
  "100base-tx": { connector: "rj45", medium: "copper", speedsMbps: [10, 100] },
  "1000base-t": { connector: "rj45", medium: "copper", speedsMbps: [10, 100, 1000] },
  "2.5gbase-t": { connector: "rj45", medium: "copper", speedsMbps: [100, 1000, 2500] },
  "5gbase-t": { connector: "rj45", medium: "copper", speedsMbps: [100, 1000, 2500, 5000] },
  "10gbase-t": {
    connector: "rj45",
    medium: "copper",
    speedsMbps: [100, 1000, 2500, 5000, 10000],
  },
  "1000base-x-sfp": { connector: "sfp", medium: "fiber", speedsMbps: [1000] },
  "10gbase-x-sfpp": { connector: "sfp+", medium: "fiber", speedsMbps: [1000, 10000] },
  "25gbase-x-sfp28": { connector: "sfp28", medium: "fiber", speedsMbps: [10000, 25000] },
  "40gbase-x-qsfpp": { connector: "qsfp+", medium: "fiber", speedsMbps: [40000] },
  "100gbase-x-qsfp28": { connector: "qsfp28", medium: "fiber", speedsMbps: [100000] },
};

const CONSOLE_TYPES: Record<string, Connector> = {
  "rj-45": "rj45-console",
  "usb-c": "usb-c",
  "usb-a": "usb-a",
};

/** NetBox interface types that are not physical ports. */
const SKIPPED_TYPES = new Set(["virtual", "lag", "bridge"]);

export function isSkippedType(type: string): boolean {
  return SKIPPED_TYPES.has(type);
}

export function isWirelessType(type: string): boolean {
  return type.startsWith("ieee802.11");
}

/** Maps an interface type. Unknown types become `x-<type>` with no speeds (caller warns). */
export function mapInterfaceType(type: string): { mapped: Mapped; known: boolean } {
  const known = INTERFACE_TYPES[type];
  if (known)
    return { mapped: { ...known, speedsMbps: [...(known.speedsMbps ?? [])] }, known: true };
  return { mapped: { connector: customConnector(type) }, known: false };
}

export function mapConsoleType(type: string | undefined): { connector: Connector; known: boolean } {
  const known = type ? CONSOLE_TYPES[type] : undefined;
  if (known) return { connector: known, known: true };
  return { connector: customConnector(type ?? "console"), known: false };
}

function customConnector(type: string): Connector {
  const slug = type
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `x-${slug || "unknown"}`;
}

const POE_STANDARDS: [RegExp, string][] = [
  [/^type1-ieee802\.3af$/, "802.3af"],
  [/^type2-ieee802\.3at$/, "802.3at"],
  [/^type3-ieee802\.3bt$/, "802.3bt-type3"],
  [/^type4-ieee802\.3bt$/, "802.3bt-type4"],
  [/^passive-24v/, "passive-24v"],
  [/^passive-48v/, "passive-48v"],
];

/** Maps `poe_mode` and `poe_type`. Returns a warning for values it cannot map cleanly. */
export function mapPoe(
  mode: string | undefined,
  type: string | undefined,
): { poe?: PoeSpec; warning?: string } {
  if (mode !== "pse" && mode !== "pd") {
    return mode ? { warning: `unknown poe_mode "${mode}"` } : {};
  }
  const poe: PoeSpec = { role: mode };
  if (!type) return { poe };
  const hit = POE_STANDARDS.find(([re]) => re.test(type));
  if (hit) {
    poe.standard = hit[1] as PoeSpec["standard"];
    return { poe };
  }
  const slug = type
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  poe.standard = `x-${slug}`;
  return { poe, warning: `unknown poe_type "${type}" mapped to x-${slug}` };
}
