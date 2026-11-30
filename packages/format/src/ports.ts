import type {
  Device,
  LayoutBreakpoint,
  NetstackDocument,
  Port,
  PortGroup,
  PortPrototype,
} from "./generated/types";

/** Upper bound of the port count for sets inferred from a device without a template. */
export const INFERRED_MAX_PORTS = 96;

/** Everything needed to resize one port group to `count` ports. */
export interface GroupResize {
  groupId: string;
  count: number;
  port: PortPrototype;
  naming: { prefix: string; start: number };
  layout?: LayoutBreakpoint[];
}

export type ResizeError = "unknown-group" | "ports-in-use";

export type ResizeResult =
  | {
      ok: true;
      ports: Port[];
      portGroups: PortGroup[];
      addedPortIds: string[];
      removedPortIds: string[];
    }
  | { ok: false; error: ResizeError; portIds?: string[] };

type DevicePorts = Pick<Device, "ports" | "portGroups">;

/**
 * Grid columns a group occupies including its trailing 1-column spacer; 0 when empty.
 * Mirrors the x computation of `layoutPortGroup`.
 */
export function groupSpan(g: Pick<PortGroup, "rows" | "gapEvery" | "portIds">): number {
  const n = g.portIds.length;
  if (n === 0) return 0;
  const rows = Math.max(1, Math.floor(g.rows));
  const cols = Math.ceil(n / rows);
  const gaps = g.gapEvery ? Math.floor((cols - 1) / g.gapEvery) * 0.5 : 0;
  return Math.ceil(cols + gaps) + 1;
}

function rowsOverlap(a: PortGroup, b: PortGroup): boolean {
  return a.origin.row < b.origin.row + b.rows && b.origin.row < a.origin.row + a.rows;
}

/**
 * Resize port groups to the requested counts, growing or shrinking each at its end, applying the
 * layout breakpoint and shifting neighbouring groups on the faceplate. Pure: never mutates `device`.
 * `inUse` holds port ids that must not be removed; a blocked shrink changes nothing.
 */
export function resizePortGroups(
  device: DevicePorts,
  resizes: readonly GroupResize[],
  newId: () => string,
  inUse: ReadonlySet<string> = new Set(),
): ResizeResult {
  let ports: Port[] = device.ports.map((p) => structuredClone(p));
  const groups: PortGroup[] = device.portGroups.map((g) => structuredClone(g));
  const addedPortIds: string[] = [];
  const removedPortIds: string[] = [];

  for (const r of resizes) {
    const group = groups.find((g) => g.id === r.groupId);
    if (!group) return { ok: false, error: "unknown-group" };
    const count = Math.max(0, Math.floor(r.count));
    const n = group.portIds.length;
    const oldSpan = groupSpan(group);
    const oldRows = group.rows;
    const oldCol = group.origin.col;

    if (count < n) {
      const dropped = group.portIds.slice(count);
      const blocked = dropped.filter((id) => inUse.has(id));
      if (blocked.length > 0) return { ok: false, error: "ports-in-use", portIds: blocked };
      const gone = new Set(dropped);
      ports = ports.filter((p) => !gone.has(p.id));
      group.portIds = group.portIds.slice(0, count);
      removedPortIds.push(...dropped);
    } else if (count > n) {
      const used = new Set(ports.map((p) => p.name));
      const added: Port[] = [];
      for (let i = n; i < count; i++) {
        let num = r.naming.start + i;
        while (used.has(`${r.naming.prefix}${num}`)) num++;
        const name = `${r.naming.prefix}${num}`;
        used.add(name);
        added.push({ ...structuredClone(r.port), id: newId(), name });
      }
      const last = group.portIds[n - 1];
      const at = last === undefined ? -1 : ports.findIndex((p) => p.id === last);
      if (at === -1) ports = [...ports, ...added];
      else ports = [...ports.slice(0, at + 1), ...added, ...ports.slice(at + 1)];
      group.portIds = [...group.portIds, ...added.map((p) => p.id)];
      addedPortIds.push(...added.map((p) => p.id));
    }

    if (r.layout && r.layout.length > 0) {
      let pick: LayoutBreakpoint | undefined;
      for (const b of r.layout) {
        if (b.minCount <= count && (!pick || b.minCount > pick.minCount)) pick = b;
      }
      if (pick) {
        group.rows = pick.rows;
        if (pick.gapEvery === undefined) delete group.gapEvery;
        else group.gapEvery = pick.gapEvery;
      }
    }

    const delta = groupSpan(group) - oldSpan;
    if (delta !== 0) {
      const oldRange = { ...group, rows: oldRows };
      for (const other of groups) {
        if (other === group || other.face !== group.face) continue;
        if (!rowsOverlap(other, oldRange) && !rowsOverlap(other, group)) continue;
        if (other.origin.col < oldCol + oldSpan) continue;
        other.origin.col = Math.max(0, other.origin.col + delta);
      }
    }
  }

  return { ok: true, ports, portGroups: groups, addedPortIds, removedPortIds };
}

const PER_PORT_FIELDS = [
  "id",
  "name",
  "label",
  "description",
  "vlan",
  "module",
  "enabled",
  "parentPortId",
  "extensions",
] as const;

/**
 * Prototype and naming derived from the group's last port; null when not inferable
 * (unknown or empty group, name without trailing digits).
 */
export function inferGroupResize(
  device: DevicePorts,
  groupId: string,
): Omit<GroupResize, "count"> | null {
  const group = device.portGroups.find((g) => g.id === groupId);
  if (!group || group.portIds.length === 0) return null;
  const lastId = group.portIds[group.portIds.length - 1];
  const last = device.ports.find((p) => p.id === lastId);
  if (!last) return null;
  const m = /^(.*?)(\d+)$/.exec(last.name);
  if (!m) return null;
  const start = Math.max(0, Number(m[2]) - (group.portIds.length - 1));
  const proto = structuredClone(last) as unknown as Record<string, unknown>;
  for (const k of PER_PORT_FIELDS) delete proto[k];
  return {
    groupId,
    port: proto as unknown as PortPrototype,
    naming: { prefix: m[1] ?? "", start },
  };
}

/** Port ids of `deviceId` referenced by links, logical-link endpoints or other ports' parentPortId. */
export function portsInUse(
  doc: Pick<NetstackDocument, "devices" | "links" | "logicalLinks">,
  deviceId: string,
): Set<string> {
  const used = new Set<string>();
  for (const l of doc.links ?? []) {
    if (l.a.deviceId === deviceId) used.add(l.a.portId);
    if (l.b.deviceId === deviceId) used.add(l.b.portId);
  }
  for (const ll of doc.logicalLinks ?? []) {
    for (const e of ll.endpoints) {
      if (e.deviceId === deviceId && e.portId !== undefined) used.add(e.portId);
    }
  }
  const device = doc.devices.find((d) => d.id === deviceId);
  for (const p of device?.ports ?? []) {
    if (p.parentPortId !== undefined) used.add(p.parentPortId);
  }
  return used;
}
