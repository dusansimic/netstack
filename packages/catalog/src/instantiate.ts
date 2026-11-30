import type { Device, DeviceCategory, DeviceType, Port, PortGroup } from "@netstack/format";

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
}

/**
 * Deep-copies a template into a Device with fresh ids for the device, its ports and port groups
 * (group `portIds` are remapped). Name is `<base>-<counter>`.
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
    id: genId(),
    portIds: group.portIds.map((portId) => idMap.get(portId) ?? portId),
  }));

  const device: Device = {
    id: genId(),
    name: options.name ?? nextName(defaultBaseName(template), options.existingNames),
    category: template.category,
    ports,
    portGroups,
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
