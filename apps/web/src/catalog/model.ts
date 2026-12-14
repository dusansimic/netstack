import { groupIdOf, groupTemplates } from "@netstack/catalog";
import type { DeviceType, Port } from "@netstack/format";

/** Vendor column value of entries without a vendor. */
export const GENERIC_VENDOR = "Generic";

export const PROVENANCE_KEY = "xyz.d4s4.netstack";

export interface CatalogFilters {
  text: string;
  /** Vendor names (exact, as shown in the table). Empty: all vendors. */
  vendors: string[];
  /** Palette group id (see `categoryGroups`). Empty: all categories. */
  group: string;
  minPorts?: number;
  maxPorts?: number;
  poe: boolean;
  sfp: boolean;
}

export const NO_FILTERS: CatalogFilters = {
  text: "",
  vendors: [],
  group: "",
  poe: false,
  sfp: false,
};

export const vendorOf = (t: DeviceType): string => t.vendor ?? GENERIC_VENDOR;

const CONNECTOR_LABELS: Record<string, string> = {
  rj45: "RJ45",
  sfp: "SFP",
  "sfp+": "SFP+",
  sfp28: "SFP28",
  sfp56: "SFP56",
  "qsfp+": "QSFP+",
  qsfp28: "QSFP28",
  qsfp56: "QSFP56",
  "qsfp-dd": "QSFP-DD",
  "rj45-console": "Console",
  "usb-a": "USB-A",
  "usb-c": "USB-C",
  wireless: "Wi-Fi",
  virtual: "Virtual",
  lc: "LC",
  sc: "SC",
  st: "ST",
  "coax-f": "Coax",
  none: "None",
};

export function connectorLabel(connector: string): string {
  return CONNECTOR_LABELS[connector] ?? connector.replace(/^x-/, "").toUpperCase();
}

/** "24× RJ45 · 2× SFP+" in order of first appearance. */
export function portSummary(t: Pick<DeviceType, "ports">): string {
  const counts = new Map<string, number>();
  for (const p of t.ports) counts.set(p.connector, (counts.get(p.connector) ?? 0) + 1);
  if (counts.size === 0) return "No ports";
  return [...counts].map(([c, n]) => `${n}× ${connectorLabel(c)}`).join(" · ");
}

export const hasSfp = (t: Pick<DeviceType, "ports">): boolean =>
  t.ports.some((p) => p.connector.startsWith("sfp") || p.connector.startsWith("qsfp"));

export const hasPoe = (t: Pick<DeviceType, "ports" | "capabilities">): boolean =>
  (t.capabilities?.poeBudgetW ?? 0) > 0 || t.ports.some((p) => p.poe?.role === "pse");

/** "120 W", or "PoE" when PoE is present but the total budget is unknown, else "". */
export function poeLabel(t: Pick<DeviceType, "ports" | "capabilities">): string {
  const budget = t.capabilities?.poeBudgetW;
  if (budget) return `${budget} W`;
  return hasPoe(t) ? "PoE" : "";
}

export function formFactorLabel(t: Pick<DeviceType, "formFactor">): string {
  const f = t.formFactor;
  if (!f) return "";
  const width = f.width === "19in" ? '19"' : f.width;
  if (f.rackUnits) return width ? `${f.rackUnits}U ${width}` : `${f.rackUnits}U`;
  return width ?? "";
}

/** Palette group ids with labels, in palette order, for the category filter. */
export function categoryGroups(templates: readonly DeviceType[]): { id: string; label: string }[] {
  return groupTemplates(templates).map(({ id, label }) => ({ id, label }));
}

/** Sorted distinct vendor names; "Generic" last. */
export function vendorsOf(templates: readonly DeviceType[]): string[] {
  const set = new Set(templates.map(vendorOf));
  return [...set].sort((a, b) =>
    a === GENERIC_VENDOR ? 1 : b === GENERIC_VENDOR ? -1 : a.localeCompare(b, "en"),
  );
}

function haystack(t: DeviceType): string {
  return [t.name, t.vendor, t.model, t.partNumber, t.category, t.catalogId, ...(t.tags ?? [])]
    .filter((s): s is string => typeof s === "string")
    .join("\n")
    .toLowerCase();
}

export function matchesFilters(t: DeviceType, f: CatalogFilters): boolean {
  const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    const h = haystack(t);
    if (!words.every((w) => h.includes(w))) return false;
  }
  if (f.vendors.length > 0 && !f.vendors.includes(vendorOf(t))) return false;
  if (f.group && groupIdOf(t.category) !== f.group) return false;
  if (f.minPorts !== undefined && t.ports.length < f.minPorts) return false;
  if (f.maxPorts !== undefined && t.ports.length > f.maxPorts) return false;
  if (f.poe && !hasPoe(t)) return false;
  if (f.sfp && !hasSfp(t)) return false;
  return true;
}

/** Filtered entries, sorted by vendor (Generic last), then model name. */
export function filterEntries(
  templates: readonly DeviceType[],
  filters: CatalogFilters,
): DeviceType[] {
  const rank = (t: DeviceType) => (t.vendor ? 0 : 1);
  return templates
    .filter((t) => matchesFilters(t, filters))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        vendorOf(a).localeCompare(vendorOf(b), "en") ||
        a.catalogId.localeCompare(b.catalogId, "en", { numeric: true }),
    );
}

const positiveInt = (s: string | null): number | undefined => {
  if (s === null || s.trim() === "") return undefined;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
};

/** Reads the filters from URL search params (unknown or malformed values are ignored). */
export function parseFilters(params: URLSearchParams): CatalogFilters {
  return {
    text: params.get("q") ?? "",
    vendors: params.getAll("vendor").filter(Boolean),
    group: params.get("group") ?? "",
    minPorts: positiveInt(params.get("min")),
    maxPorts: positiveInt(params.get("max")),
    poe: params.get("poe") === "1",
    sfp: params.get("sfp") === "1",
  };
}

/** Writes the filters into `base` (keeps unrelated params such as the open entry). Defaults are omitted. */
export function filtersToParams(f: CatalogFilters, base = new URLSearchParams()): URLSearchParams {
  const out = new URLSearchParams(base);
  for (const key of ["q", "vendor", "group", "min", "max", "poe", "sfp"]) out.delete(key);
  if (f.text) out.set("q", f.text);
  for (const v of f.vendors) out.append("vendor", v);
  if (f.group) out.set("group", f.group);
  if (f.minPorts !== undefined) out.set("min", String(f.minPorts));
  if (f.maxPorts !== undefined) out.set("max", String(f.maxPorts));
  if (f.poe) out.set("poe", "1");
  if (f.sfp) out.set("sfp", "1");
  return out;
}

export interface NetboxProvenance {
  path: string;
  commit: string;
}

/** NetBox origin recorded in `extensions["xyz.d4s4.netstack"].netbox`, if any. */
export function netboxProvenance(t: Pick<DeviceType, "extensions">): NetboxProvenance | undefined {
  const ext = t.extensions?.[PROVENANCE_KEY];
  if (typeof ext !== "object" || ext === null) return undefined;
  const nb = (ext as { netbox?: unknown }).netbox;
  if (typeof nb !== "object" || nb === null) return undefined;
  const { path, commit } = nb as { path?: unknown; commit?: unknown };
  return typeof path === "string" && typeof commit === "string" ? { path, commit } : undefined;
}

/** Notes recorded next to the provenance, if any. */
export function provenanceNotes(t: Pick<DeviceType, "extensions">): string | undefined {
  const ext = t.extensions?.[PROVENANCE_KEY];
  const notes = typeof ext === "object" && ext !== null ? (ext as { notes?: unknown }).notes : null;
  return typeof notes === "string" && notes ? notes : undefined;
}

/** Link target for the entry's source; only http(s) URLs are linked. */
export function safeSourceUrl(t: Pick<DeviceType, "source">): string | undefined {
  if (!t.source) return undefined;
  try {
    const url = new URL(t.source);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** "PSE 802.3at 30 W" for the port table; empty without PoE. */
export function portPoeLabel(p: Pick<Port, "poe">): string {
  if (!p.poe) return "";
  const parts: string[] = [p.poe.role.toUpperCase()];
  if (p.poe.standard) parts.push(p.poe.standard);
  if (p.poe.budgetW) parts.push(`${p.poe.budgetW} W`);
  return parts.join(" ");
}

/** JSON text and file name for downloading an entry. */
export function entryDownload(t: DeviceType): { filename: string; text: string } {
  const slug = t.catalogId.replaceAll("/", "-");
  return { filename: `${slug}.device-type.json`, text: `${JSON.stringify(t, null, 2)}\n` };
}
