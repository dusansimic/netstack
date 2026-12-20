import type { Device, DeviceType, GroupResize, PortGroup } from "@netstack/format";
import { INFERRED_MAX_PORTS, inferGroupResize } from "@netstack/format";
import { isBrandedCatalogId, resolveCatalogId } from "./index";

export interface ResolvedPortSet {
  id: string;
  label: string;
  min: number;
  max: number;
  prompt: boolean;
  source: "template" | "inferred";
  groups: (Omit<GroupResize, "count"> & { deviceGroupId: string })[];
  /** Current count (the first group's portIds length). */
  count: number;
}

/** Port sets of a template at their default counts; `deviceGroupId` equals the template group id. */
export function templatePortSets(template: DeviceType): ResolvedPortSet[] {
  return (template.adjustablePorts ?? []).map((set) => {
    const first = template.portGroups.find((g) => g.id === set.groups[0]?.groupId);
    return {
      id: set.id,
      label: set.label,
      min: set.min,
      max: set.max,
      prompt: set.prompt === true,
      source: "template" as const,
      groups: set.groups.map((g) => ({
        groupId: g.groupId,
        deviceGroupId: g.groupId,
        port: g.port,
        naming: g.naming,
        ...(set.layout ? { layout: set.layout } : {}),
      })),
      count: first?.portIds.length ?? 0,
    };
  });
}

function shapeOf(device: Pick<Device, "ports">, g: PortGroup): string | undefined {
  if (g.shape) return g.shape;
  const first = device.ports.find((p) => p.id === g.portIds[0]);
  return first?.connector;
}

function templateShape(template: DeviceType, groupId: string): string | undefined {
  const g = template.portGroups.find((x) => x.id === groupId);
  if (!g) return undefined;
  if (g.shape) return g.shape;
  return template.adjustablePorts?.flatMap((s) => s.groups).find((x) => x.groupId === groupId)?.port
    .connector;
}

function resolveFromTemplate(device: Device, template: DeviceType): ResolvedPortSet[] {
  const sets = templatePortSets(template);
  const byId = new Map(device.portGroups.map((g) => [g.id, g]));
  const mapping = new Map<string, string>();
  if (template.portGroups.some((g) => byId.has(g.id))) {
    for (const g of template.portGroups) if (byId.has(g.id)) mapping.set(g.id, g.id);
  } else {
    // Legacy devices: walk template groups in order, taking the next unmapped device group of the same shape.
    let from = 0;
    for (const tg of template.portGroups) {
      const want = templateShape(template, tg.id);
      for (let i = from; i < device.portGroups.length; i++) {
        const dg = device.portGroups[i] as PortGroup;
        if (shapeOf(device, dg) === want) {
          mapping.set(tg.id, dg.id);
          from = i + 1;
          break;
        }
      }
    }
  }
  const out: ResolvedPortSet[] = [];
  for (const set of sets) {
    const mapped = set.groups.map((g) => ({ g, to: mapping.get(g.groupId) }));
    if (mapped.some((m) => m.to === undefined)) continue;
    const groups = mapped.map(({ g, to }) => ({ ...g, deviceGroupId: to as string }));
    const first = device.portGroups.find((g) => g.id === groups[0]?.deviceGroupId);
    out.push({ ...set, groups, count: first?.portIds.length ?? 0 });
  }
  return out;
}

/**
 * Adjustable port sets of a placed device. Template-backed devices (catalogRef, incl. legacy ids)
 * use the template's sets; devices without a template get one inferred set per inferable group.
 */
export function resolvePortSets(device: Device): ResolvedPortSet[] {
  const id = device.catalogRef?.catalogId;
  // Branded models have fixed ports; also true before the branded chunk is registered.
  if (id && isBrandedCatalogId(id)) return [];
  const resolved = id ? resolveCatalogId(id) : undefined;
  if (resolved) return resolveFromTemplate(device, resolved.template);
  const out: ResolvedPortSet[] = [];
  for (const g of device.portGroups) {
    const inferred = inferGroupResize(device, g.id);
    if (!inferred) continue;
    const connector = device.ports.find((p) => p.id === g.portIds[0])?.connector ?? "ports";
    out.push({
      id: g.id,
      label: g.label ?? connector,
      min: 1,
      max: INFERRED_MAX_PORTS,
      prompt: false,
      source: "inferred",
      groups: [{ ...inferred, deviceGroupId: g.id }],
      count: g.portIds.length,
    });
  }
  return out;
}
