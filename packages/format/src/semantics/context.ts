import type { Device, Group, Link, NetstackDocument, Network, Port } from "../generated/types";

/** Lookup maps built once per validation. When ids are duplicated the first occurrence wins. */
export interface Ctx {
  doc: NetstackDocument;
  devices: Map<string, { device: Device; index: number }>;
  /** deviceId -> portId -> port. */
  ports: Map<string, Map<string, Port>>;
  groups: Map<string, { group: Group; index: number }>;
  networks: Map<string, Network>;
  links: Map<string, Link>;
  logicalLinkIds: Set<string>;
}

export function buildContext(doc: NetstackDocument): Ctx {
  const devices = new Map<string, { device: Device; index: number }>();
  const ports = new Map<string, Map<string, Port>>();
  doc.devices.forEach((device, index) => {
    if (devices.has(device.id)) return;
    devices.set(device.id, { device, index });
    const m = new Map<string, Port>();
    for (const port of device.ports) if (!m.has(port.id)) m.set(port.id, port);
    ports.set(device.id, m);
  });
  const groups = new Map<string, { group: Group; index: number }>();
  doc.groups.forEach((group, index) => {
    if (!groups.has(group.id)) groups.set(group.id, { group, index });
  });
  const networks = new Map<string, Network>();
  for (const n of doc.networks) if (!networks.has(n.id)) networks.set(n.id, n);
  const links = new Map<string, Link>();
  for (const l of doc.links) if (!links.has(l.id)) links.set(l.id, l);
  return {
    doc,
    devices,
    ports,
    groups,
    networks,
    links,
    logicalLinkIds: new Set(doc.logicalLinks.map((l) => l.id)),
  };
}

export const deviceName = (ctx: Ctx, id: string): string => ctx.devices.get(id)?.device.name ?? id;

export function portLabel(ctx: Ctx, deviceId: string, portId: string): string {
  const port = ctx.ports.get(deviceId)?.get(portId);
  return `${deviceName(ctx, deviceId)}:${port?.name ?? portId}`;
}

export const portKey = (deviceId: string, portId: string): string => `${deviceId}\u0000${portId}`;

/** A physical link whose both endpoints resolve to existing ports. */
export interface ResolvedLink {
  link: Link;
  index: number;
  portA: Port;
  portB: Port;
}

export function resolveLinks(ctx: Ctx): ResolvedLink[] {
  const out: ResolvedLink[] = [];
  ctx.doc.links.forEach((link, index) => {
    const portA = ctx.ports.get(link.a.deviceId)?.get(link.a.portId);
    const portB = ctx.ports.get(link.b.deviceId)?.get(link.b.portId);
    if (portA && portB) out.push({ link, index, portA, portB });
  });
  return out;
}
