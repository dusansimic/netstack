import {
  type Device,
  type DeviceCategory,
  type DeviceType,
  type GroupResize,
  type Port,
  type PortGroup,
  resizePortGroups,
} from "@netstack/format";

/** Short base name for auto-naming instances ("switch-1", "ap-2", "vm-3"). */
const BASE_NAMES: Partial<Record<DeviceCategory, string>> = {
  "switch-l2": "switch",
  "switch-l3": "switch",
  "access-point": "ap",
  "wireless-controller": "wlc",
  "patch-panel": "patch-panel",
  generic: "device",
};

export function defaultBaseName(template: Pick<DeviceType, "category">): string {
  return BASE_NAMES[template.category] ?? template.category.replace(/^x-/, "");
}

/** Lowest `base-N` (N >= 1) not present in `existingNames`. */
export function nextName(base: string, existingNames: Iterable<string> = []): string {
  const taken = new Set(existingNames);
  let n = 1;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export interface InstantiateOptions {
  /** Names already used in the document; the counter skips them. */
  existingNames?: Iterable<string>;
  /** Id generator (defaults to crypto.randomUUID). */
  newId?: () => string;
  /** Overrides the generated name. */
  name?: string;
  /** Port counts per `AdjustablePortSet.id`; clamped to the set's range. Unlisted sets keep their default. */
  portCounts?: Record<string, number>;
}

/**
 * Deep-copies a template into a Device with fresh ids for the device, its ports and port groups
 * (group `portIds` are remapped). Group ids are kept from the template. Name is `<base>-<counter>`.
 */
export function instantiateTemplate(
  template: DeviceType,
  options: InstantiateOptions = {},
): Device {
  const genId = options.newId ?? (() => crypto.randomUUID());
  const idMap = new Map<string, string>();
  const ports: Port[] = template.ports.map((port) => {
    const id = genId();
    idMap.set(port.id, id);
    return { ...structuredClone(port), id };
  });
  const portGroups: PortGroup[] = template.portGroups.map((group) => ({
    ...structuredClone(group),
    portIds: group.portIds.map((portId) => idMap.get(portId) ?? portId),
  }));

  let finalPorts = ports;
  let finalGroups = portGroups;
  for (const set of template.adjustablePorts ?? []) {
    const wanted = options.portCounts?.[set.id];
    if (wanted === undefined || !Number.isFinite(wanted)) continue;
    const count = Math.min(set.max, Math.max(set.min, Math.round(wanted)));
    const resizes: GroupResize[] = set.groups.map((g) => ({
      groupId: g.groupId,
      count,
      port: g.port,
      naming: g.naming,
      ...(set.layout ? { layout: set.layout } : {}),
    }));
    const result = resizePortGroups({ ports: finalPorts, portGroups: finalGroups }, resizes, genId);
    if (!result.ok) throw new Error(`Cannot resize port set "${set.id}": ${result.error}`);
    finalPorts = result.ports;
    finalGroups = result.portGroups;
  }

  const device: Device = {
    id: genId(),
    name: options.name ?? nextName(defaultBaseName(template), options.existingNames),
    category: template.category,
    ports: finalPorts,
    portGroups: finalGroups,
    catalogRef: { catalogId: template.catalogId, version: template.version },
  };
  if (template.vendor) device.vendor = template.vendor;
  if (template.model) device.model = template.model;
  if (template.partNumber) device.partNumber = template.partNumber;
  if (template.formFactor) device.formFactor = structuredClone(template.formFactor);
  if (template.capabilities) device.capabilities = structuredClone(template.capabilities);
  if (template.tags) device.tags = [...template.tags];
  if (template.category === "vm" || template.category === "container") device.virtual = true;
  return device;
}
