import type {
  Cable,
  CableCategory,
  CableMedium,
  Capabilities,
  Device,
  DeviceCategory,
  Link,
  ViewNodeDisplay,
} from "@netstack/format";

/**
 * Pure model of the inspector forms: raw string values <-> document patches, plus the validation
 * that keeps invalid input out of the document. No React in here.
 */

const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4 = new RegExp(`^(?:${OCTET}\\.){3}${OCTET}$`);
const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export const isIpv4 = (s: string) => IPV4.test(s);

export function isIpv6(s: string): boolean {
  if (!/^[0-9a-fA-F:.]+$/.test(s) || !s.includes(":")) return false;
  try {
    new URL(`http://[${s}]/`);
    return true;
  } catch {
    return false;
  }
}

export function isUri(s: string): boolean {
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\S+$/.test(s)) return false;
  try {
    new URL(s);
    return true;
  } catch {
    return false;
  }
}

export const DEVICE_CATEGORIES = [
  "internet",
  "modem",
  "ont",
  "gateway",
  "router",
  "firewall",
  "switch-l2",
  "switch-l3",
  "access-point",
  "wireless-controller",
  "server",
  "hypervisor",
  "nas",
  "vm",
  "container",
  "pc",
  "laptop",
  "phone",
  "printer",
  "camera",
  "iot",
  "patch-panel",
  "media-converter",
  "poe-injector",
  "ups",
  "pdu",
  "power-source",
  "ats",
  "cloud-service",
  "generic",
] as const satisfies readonly DeviceCategory[];

export const DISPLAY_MODES = ["faceplate", "compact", "icon"] as const satisfies readonly [
  ViewNodeDisplay,
  ...ViewNodeDisplay[],
];

export const CABLE_MEDIA = [
  "copper",
  "fiber-sm",
  "fiber-mm",
  "dac",
  "aoc",
  "console",
] as const satisfies readonly CableMedium[];

const COPPER_CATEGORIES = ["cat5", "cat5e", "cat6", "cat6a", "cat7", "cat8"] as const;
const FIBER_CATEGORIES = ["om3", "om4", "om5", "os2"] as const;

/** Cable categories that make sense for a medium (all of them for media without a grade). */
export function categoriesForMedium(medium: string): readonly CableCategory[] {
  if (medium === "copper") return COPPER_CATEGORIES;
  if (medium === "fiber-sm" || medium === "fiber-mm") return FIBER_CATEGORIES;
  return [...COPPER_CATEGORIES, ...FIBER_CATEGORIES];
}

// --- device ------------------------------------------------------------------------------------

export type DeviceTextField =
  | "name"
  | "hostname"
  | "vendor"
  | "model"
  | "serial"
  | "assetTag"
  | "mgmtIpv4"
  | "mgmtIpv6"
  | "mgmtUrl"
  | "poeBudgetW"
  | "tags"
  | "notes";
export type DeviceSelectField = "category" | "display";
export type DeviceField = DeviceTextField | DeviceSelectField;
export type DeviceFormValues = Record<DeviceField, string>;

export function deviceFormValues(device: Device, display: ViewNodeDisplay): DeviceFormValues {
  return {
    name: device.name,
    hostname: device.hostname ?? "",
    vendor: device.vendor ?? "",
    model: device.model ?? "",
    serial: device.serial ?? "",
    assetTag: device.assetTag ?? "",
    mgmtIpv4: device.mgmt?.ipv4 ?? "",
    mgmtIpv6: device.mgmt?.ipv6 ?? "",
    mgmtUrl: device.mgmt?.url ?? "",
    poeBudgetW:
      device.capabilities?.poeBudgetW === undefined ? "" : String(device.capabilities.poeBudgetW),
    tags: (device.tags ?? []).join(", "),
    notes: device.notes ?? "",
    category: device.category,
    display,
  };
}

export function parseTags(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
}

/** Error message for a raw field value, or undefined when it is acceptable. */
export function validateDeviceField(field: DeviceField, raw: string): string | undefined {
  const v = raw.trim();
  switch (field) {
    case "name":
      return v ? undefined : "Name is required";
    case "mgmtIpv4":
      return !v || isIpv4(v) ? undefined : "Enter an IPv4 address like 10.0.0.2";
    case "mgmtIpv6":
      return !v || isIpv6(v) ? undefined : "Enter a valid IPv6 address";
    case "mgmtUrl":
      return !v || isUri(v) ? undefined : "Enter a URL like https://10.0.0.2";
    case "poeBudgetW":
      if (!v) return undefined;
      return Number.isFinite(Number(v)) && Number(v) >= 0
        ? undefined
        : "Must be a number, 0 or more";
    default:
      return undefined;
  }
}

/** Boolean capability flags edited as checkboxes. */
export const CAPABILITY_FLAGS = [
  "layer3",
  "managed",
  "wireless",
  "controller",
  "nvr",
] as const satisfies readonly (keyof Capabilities)[];
export type CapabilityFlag = (typeof CAPABILITY_FLAGS)[number];

/** Patch for `capabilities`: undefined values drop their key, an empty object drops the object. */
function capabilitiesPatch(device: Device, change: Partial<Capabilities>): DevicePatch {
  const next: Capabilities = { ...device.capabilities, ...change };
  for (const k of Object.keys(next) as (keyof Capabilities)[]) {
    if (next[k] === undefined) delete next[k];
  }
  return { capabilities: Object.keys(next).length > 0 ? next : undefined };
}

/** The patch that sets or clears one capability flag (an unchecked flag removes its key), or null when unchanged. */
export function capabilityFlagPatch(
  device: Device,
  flag: CapabilityFlag,
  on: boolean,
): DevicePatch | null {
  if ((device.capabilities?.[flag] === true) === on) return null;
  return capabilitiesPatch(device, { [flag]: on ? true : undefined });
}

type DevicePatch = Partial<Omit<Device, "id">>;

/**
 * The patch that applies `raw` to `device` for one field, or null when the value is invalid or
 * already what the device has (so nothing is written and no history entry is created).
 * Empty strings remove optional properties.
 */
export function deviceFieldPatch(
  device: Device,
  field: DeviceTextField | "category",
  raw: string,
): DevicePatch | null {
  if (field !== "category" && validateDeviceField(field, raw)) return null;
  const v = field === "notes" ? raw : raw.trim();
  const optional = (key: "hostname" | "vendor" | "model" | "serial" | "assetTag" | "notes") =>
    (device[key] ?? "") === v ? null : { [key]: v === "" ? undefined : v };
  switch (field) {
    case "name":
      return device.name === v ? null : { name: v };
    case "category":
      return device.category === v ? null : { category: v as DeviceCategory };
    case "hostname":
    case "vendor":
    case "model":
    case "serial":
    case "assetTag":
    case "notes":
      return optional(field);
    case "poeBudgetW": {
      const current = device.capabilities?.poeBudgetW;
      if ((current === undefined ? "" : String(current)) === v) return null;
      return capabilitiesPatch(device, { poeBudgetW: v === "" ? undefined : Number(v) });
    }
    case "tags": {
      const tags = parseTags(raw);
      const current = device.tags ?? [];
      if (tags.length === current.length && tags.every((t, i) => t === current[i])) return null;
      return { tags: tags.length > 0 ? tags : undefined };
    }
    case "mgmtIpv4":
    case "mgmtIpv6":
    case "mgmtUrl": {
      const key = field === "mgmtIpv4" ? "ipv4" : field === "mgmtIpv6" ? "ipv6" : "url";
      if ((device.mgmt?.[key] ?? "") === v) return null;
      const mgmt = { ...device.mgmt, [key]: v === "" ? undefined : v };
      for (const k of Object.keys(mgmt) as (keyof typeof mgmt)[]) {
        if (mgmt[k] === undefined) delete mgmt[k];
      }
      return { mgmt: Object.keys(mgmt).length > 0 ? mgmt : undefined };
    }
  }
}

// --- link --------------------------------------------------------------------------------------

export type LinkField =
  | "medium"
  | "category"
  | "lengthM"
  | "color"
  | "cableLabel"
  | "negotiatedSpeedMbps"
  | "notes";
export type LinkFormValues = Record<LinkField, string>;

/** Select value for "no cable" / "no category". */
export const NONE = "none";

export function linkFormValues(link: Link): LinkFormValues {
  return {
    medium: link.cable?.medium ?? NONE,
    category: link.cable?.category ?? NONE,
    lengthM: link.cable?.lengthM === undefined ? "" : String(link.cable.lengthM),
    color: link.cable?.color ?? "",
    cableLabel: link.cable?.label ?? "",
    negotiatedSpeedMbps:
      link.negotiatedSpeedMbps === undefined ? "" : String(link.negotiatedSpeedMbps),
    notes: link.notes ?? "",
  };
}

export function validateLinkField(field: LinkField, raw: string): string | undefined {
  const v = raw.trim();
  switch (field) {
    case "lengthM":
      if (!v) return undefined;
      return Number.isFinite(Number(v)) && Number(v) > 0 ? undefined : "Must be a number above 0";
    case "negotiatedSpeedMbps":
      if (!v) return undefined;
      return /^\d+$/.test(v) && Number(v) >= 1 ? undefined : "Whole Mbps, at least 1";
    case "color":
      return !v || HEX_COLOR.test(v) ? undefined : "Use a hex color like #f59e0b";
    default:
      return undefined;
  }
}

type LinkPatch = Partial<Omit<Link, "id" | "a" | "b">>;

/** See {@link deviceFieldPatch}. Cable properties need a medium; clearing the medium drops the cable. */
export function linkFieldPatch(link: Link, field: LinkField, raw: string): LinkPatch | null {
  if (validateLinkField(field, raw)) return null;
  const v = raw.trim();
  const cable = link.cable;
  const merged = (base: Cable | undefined, change: Partial<Cable>): Cable => {
    const next = { ...base, ...change } as Cable;
    for (const k of Object.keys(next) as (keyof Cable)[]) {
      if (next[k] === undefined) delete next[k];
    }
    return next;
  };
  const withCable = (change: Partial<Cable>): LinkPatch | null =>
    cable ? { cable: merged(cable, change) } : null;
  switch (field) {
    case "medium": {
      if (v === NONE) return cable ? { cable: undefined } : null;
      if (cable?.medium === v) return null;
      const keepCategory = cable?.category && categoriesForMedium(v).includes(cable.category);
      return {
        cable: merged(cable, {
          medium: v as CableMedium,
          category: keepCategory ? cable?.category : undefined,
        }),
      };
    }
    case "category":
      return (cable?.category ?? NONE) === v
        ? null
        : withCable({ category: v === NONE ? undefined : (v as CableCategory) });
    case "lengthM":
      return (cable?.lengthM === undefined ? "" : String(cable.lengthM)) === v
        ? null
        : withCable({ lengthM: v === "" ? undefined : Number(v) });
    case "color":
      return (cable?.color ?? "") === v ? null : withCable({ color: v === "" ? undefined : v });
    case "cableLabel":
      return (cable?.label ?? "") === v ? null : withCable({ label: v === "" ? undefined : v });
    case "negotiatedSpeedMbps":
      return (link.negotiatedSpeedMbps === undefined ? "" : String(link.negotiatedSpeedMbps)) === v
        ? null
        : { negotiatedSpeedMbps: v === "" ? undefined : Number(v) };
    case "notes":
      return (link.notes ?? "") === raw ? null : { notes: raw === "" ? undefined : raw };
  }
}
