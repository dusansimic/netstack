import type {
  Capabilities,
  DeviceType,
  Port,
  PortGroup,
  PortRole,
  PortShape,
} from "@netstack/format";
import { slugify, vendorSlug } from "../slug";
import {
  isSkippedType,
  isWirelessType,
  type Mapped,
  mapConsoleType,
  mapInterfaceType,
  mapPoe,
} from "./map";
import { matchRule, sourceFromComments } from "./rules";
import type { ImportResult, NetBoxDevice, NetBoxSource, VendorRules } from "./types";

export const SCHEMA_URL = "https://netstack.d4s4.xyz/schema/v1/device-type.schema.json";
export const EXTENSION_KEY = "xyz.d4s4.netstack";
/** Items a branded entry must have checked (plan D12). */
export const CHECK_ITEMS = ["ports", "speeds", "poe", "capabilities", "layout"] as const;

type Kind = "rj45" | "sfp" | "qsfp" | "wan" | "console" | "wireless" | "other";

interface Drafted {
  port: Port;
  kind: Kind;
}

const WAN_RE = /(^|[^a-z])(wan|internet)([^a-z]|$)/i;

function shapeOf(kind: Kind, connector: string): PortShape {
  if (kind === "rj45" || kind === "wan") return "rj45";
  if (kind === "sfp") return "sfp";
  if (kind === "qsfp") return "qsfp";
  if (kind === "wireless") return "round";
  return connector === "rj45-console" ? "rj45" : "generic";
}

function familyOf(m: Mapped): Kind {
  if (m.connector === "rj45") return "rj45";
  if (m.connector.startsWith("sfp")) return "sfp";
  if (m.connector.startsWith("qsfp")) return "qsfp";
  return "other";
}

function uniqueId(base: string, used: Set<string>): string {
  const id0 = base || "port";
  let id = id0;
  for (let n = 2; used.has(id); n++) id = `${id0}-${n}`;
  used.add(id);
  return id;
}

const GROUP_LABEL: Record<Kind, string> = {
  rj45: "RJ45",
  sfp: "SFP",
  qsfp: "QSFP",
  wan: "WAN",
  console: "Console",
  wireless: "Wi-Fi",
  other: "Other",
};

/**
 * Builds a draft DeviceType from a parsed NetBox device file (plan section 5). Pure: no I/O.
 * The draft is incomplete by design: `checked` is empty and the check step fills the rest.
 */
export function buildDraft(
  device: NetBoxDevice,
  source: NetBoxSource,
  rules: VendorRules,
  options: { slug?: string } = {},
): ImportResult {
  const warnings: string[] = [];
  const vendor = device.manufacturer;
  const match = matchRule(device, rules);
  if (!match) {
    warnings.push(
      `no vendor rule matches "${device.part_number ?? device.model}": category set to generic, capabilities and tags empty`,
    );
  }
  const category = match?.rule.category ?? "generic";
  const rackMounted = (device.u_height ?? 0) >= 1;

  const usedIds = new Set<string>();
  const drafted: Drafted[] = [];
  let wireless = false;
  let hasPse = false;

  const defaultRole = (kind: Kind): PortRole => {
    if (category.startsWith("switch")) return kind === "rj45" ? "access" : "uplink";
    if (category === "gateway" || category === "router") return "lan";
    if (category === "access-point") return "lan";
    return "any";
  };

  for (const iface of device.interfaces ?? []) {
    if (isSkippedType(iface.type)) {
      warnings.push(`skipped interface "${iface.name}" (type ${iface.type})`);
      continue;
    }
    if (isWirelessType(iface.type)) {
      wireless = true;
      continue;
    }
    const { mapped, known } = mapInterfaceType(iface.type);
    if (!known) {
      warnings.push(
        `interface "${iface.name}": unknown type "${iface.type}", connector ${mapped.connector}`,
      );
    }
    const wan = WAN_RE.test(`${iface.label ?? ""} ${iface.description ?? ""}`);
    const family = familyOf(mapped);
    const kind: Kind = wan ? "wan" : family;
    const port: Port = {
      id: uniqueId(slugify(iface.name), usedIds),
      name: iface.name,
      connector: mapped.connector,
    };
    if (iface.label) port.label = iface.label;
    if (iface.description) port.description = iface.description;
    if (mapped.medium) port.medium = mapped.medium;
    if (mapped.speedsMbps?.length) port.speedsMbps = mapped.speedsMbps;
    port.role = iface.mgmt_only ? "mgmt" : wan ? "wan" : defaultRole(family);
    const { poe, warning } = mapPoe(iface.poe_mode, iface.poe_type);
    if (warning) warnings.push(`interface "${iface.name}": ${warning}`);
    if (poe) {
      port.poe = poe;
      if (poe.role === "pse") hasPse = true;
    }
    drafted.push({ port, kind: iface.mgmt_only ? "console" : kind });
  }

  for (const c of device["console-ports"] ?? []) {
    const { connector, known } = mapConsoleType(c.type);
    if (!known)
      warnings.push(`console port "${c.name}": unknown type "${c.type}", connector ${connector}`);
    const port: Port = {
      id: uniqueId(slugify(c.name), usedIds),
      name: c.name,
      connector,
      medium: "console",
      role: "console",
    };
    if (c.label) port.label = c.label;
    if (c.description) port.description = c.description;
    drafted.push({ port, kind: "console" });
  }

  if (wireless) {
    drafted.push({
      port: {
        id: uniqueId("wifi", usedIds),
        name: "Wi-Fi",
        connector: "wireless",
        medium: "wireless",
        role: "access",
      },
      kind: "wireless",
    });
  }

  for (const key of ["module-bays", "front-ports", "rear-ports"] as const) {
    if ((device[key]?.length ?? 0) > 0)
      warnings.push(`${key} are not imported (${device[key]?.length})`);
  }

  // Layout heuristic (plan 5.5): runs of the same kind in NetBox order, left to right.
  // Console and wireless ports go last, whatever their NetBox position.
  const tail: Kind[] = ["console", "wireless"];
  const body = drafted.filter((d) => !tail.includes(d.kind));
  const rest = drafted.filter((d) => tail.includes(d.kind));
  const runs: { kind: Kind; items: Drafted[] }[] = [];
  for (const d of [...body, ...rest]) {
    const last = runs.at(-1);
    const sameRun =
      last &&
      last.kind === d.kind &&
      (d.kind !== "console" || (last.items[0] as Drafted).port.connector === d.port.connector);
    if (sameRun) last.items.push(d);
    else runs.push({ kind: d.kind, items: [d] });
  }
  const portGroups: PortGroup[] = [];
  const groupIds = new Set<string>();
  let col = 0;
  for (const run of runs) {
    const rows = run.kind === "rj45" && rackMounted && run.items.length >= 8 ? 2 : 1;
    const first = run.items[0]?.port as Port;
    const id = uniqueId(
      `g-${slugify(run.kind === "rj45" || run.kind === "wan" ? run.kind : first.connector)}`,
      groupIds,
    );
    portGroups.push({
      id,
      face: "front",
      origin: { col, row: 0 },
      rows,
      numbering: "column-major",
      shape: shapeOf(run.kind, first.connector),
      label:
        run.kind === "sfp" || run.kind === "qsfp"
          ? first.connector.toUpperCase()
          : GROUP_LABEL[run.kind],
      portIds: run.items.map((d) => d.port.id),
    });
    col += Math.ceil(run.items.length / rows) + 1;
  }

  const capabilities: Capabilities = {
    managed: match?.rule.capabilities.includes("managed") ?? false,
    layer3: match?.rule.capabilities.includes("layer3") ?? false,
  };
  if (match?.rule.capabilities.includes("controller")) capabilities.controller = true;
  if (match?.rule.capabilities.includes("nvr")) capabilities.nvr = true;
  if (wireless || match?.rule.capabilities.includes("wireless")) capabilities.wireless = true;

  const modelSlug = (() => {
    if (options.slug) return options.slug;
    const own = device.slug ?? slugify(device.model);
    const prefix = `${vendorSlug(vendor)}-`;
    return own.startsWith(prefix) ? own.slice(prefix.length) : own;
  })();

  const src = sourceFromComments(
    device.comments,
    match?.domains ?? rules.vendors[vendor]?.domains ?? [],
  );
  if (!src)
    warnings.push(
      "no vendor URL in NetBox comments: set `source` to the datasheet or product page",
    );

  const draft: DeviceType = {
    $schema: SCHEMA_URL,
    catalogId: `${vendorSlug(vendor)}/${modelSlug}`,
    version: "1.0.0",
    name: `${vendor} ${device.model}`,
    category,
    vendor,
    model: device.model,
    ...(device.part_number ? { partNumber: device.part_number } : {}),
    ...(src ? { source: src } : {}),
    formFactor: rackMounted
      ? { rackUnits: device.u_height as number, width: "19in" }
      : { width: "desktop" },
    capabilities,
    tags: [...(match?.rule.tags ?? [])],
    ports: drafted.map((d) => d.port),
    portGroups,
    extensions: {
      [EXTENSION_KEY]: { netbox: { path: source.path, commit: source.commit }, checked: [] },
    },
  };

  const toCheck = [
    ...warnings.map((w) => `warning: ${w}`),
    "ports: count and names against the datasheet",
    "speeds: datasheet exceptions to the default speed lists",
    hasPse
      ? "poe: set capabilities.poeBudgetW (and per-port budgetW if listed) from the datasheet"
      : "poe: confirm there is no PoE output",
    "capabilities: category, managed, layer3, controller, wireless, nvr, form factor",
    "layout: compare rows, numbering, gapEvery and group order with a front photo",
    "then add each confirmed item to extensions[xyz.d4s4.netstack].checked and write notes",
  ];
  return { draft, warnings, toCheck };
}
