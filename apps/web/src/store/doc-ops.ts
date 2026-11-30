import type {
  Cable,
  Device,
  Group,
  GroupKind,
  GroupResize,
  Link,
  LogicalEndpoint,
  LogicalLink,
  LogicalLinkKind,
  NetstackDocument,
  PortRef,
  ResizeError,
  View,
  ViewLayers,
  ViewNodeDisplay,
} from "@netstack/format";
import { portsInUse, resizePortGroups } from "@netstack/format";
import { inferCable } from "@/canvas/cable-style";
import { GUEST_CATEGORIES, GUEST_PAD, HOST_CATEGORIES } from "@/canvas/drop";
import { portKey } from "./mapping";

/** Deep copy of JSON data; works on immer drafts (structuredClone does not). */
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Pure mutations of a NetstackDocument. They take an immer draft (or any mutable copy) and never
 * touch React Flow state. The store wraps them in `produce`.
 */

export type ConnectError = "same-port" | "port-occupied" | "unknown-port";
export type ConnectResult = { ok: true; linkId: string } | { ok: false; error: ConnectError };

const findPort = (doc: NetstackDocument, ref: PortRef) =>
  doc.devices.find((d) => d.id === ref.deviceId)?.ports.find((p) => p.id === ref.portId);

const isOccupied = (doc: NetstackDocument, ref: PortRef) =>
  doc.links.some(
    (l) =>
      (l.a.deviceId === ref.deviceId && l.a.portId === ref.portId) ||
      (l.b.deviceId === ref.deviceId && l.b.portId === ref.portId),
  );

/** Port keys (deviceId\0portId) used by a physical link. */
export function occupiedPorts(doc: Pick<NetstackDocument, "links">): Set<string> {
  const set = new Set<string>();
  for (const l of doc.links) {
    set.add(portKey(l.a.deviceId, l.a.portId));
    set.add(portKey(l.b.deviceId, l.b.portId));
  }
  return set;
}

/** Why `a` and `b` cannot be connected right now, or null when they can. */
export function connectError(doc: NetstackDocument, a: PortRef, b: PortRef): ConnectError | null {
  if (a.deviceId === b.deviceId && a.portId === b.portId) return "same-port";
  if (!findPort(doc, a) || !findPort(doc, b)) return "unknown-port";
  if (isOccupied(doc, a) || isOccupied(doc, b)) return "port-occupied";
  return null;
}

export const firstView = (doc: NetstackDocument): View => doc.views[0];

export interface AddDeviceOptions {
  display?: ViewNodeDisplay;
  /** View parent (group or host device); position is then relative to it. */
  parentRef?: string;
  /** Mark the device as hosted by this device. */
  hostId?: string;
  /** Put the device into this group (`Device.groupId`). */
  groupId?: string;
  /** Mount the device in this rack group (lowest free U on the front, `Device.rack`). */
  rackGroupId?: string;
  /** Sets the size of a view node (a host grown to contain its new guest). */
  resizeParent?: { ref: string; width: number; height: number };
}

export function addDevice(
  doc: NetstackDocument,
  device: Device,
  position: { x: number; y: number },
  opts: AddDeviceOptions = {},
): void {
  const d: Device = { ...device };
  if (opts.hostId) d.hostId = opts.hostId;
  if (opts.groupId) d.groupId = opts.groupId;
  if (opts.rackGroupId) {
    const uHeight = d.formFactor?.rackUnits ?? 1;
    d.rack = {
      groupId: opts.rackGroupId,
      uStart: freeRackSlot(doc, opts.rackGroupId, uHeight, d.id),
      uHeight,
      face: "front",
    };
  }
  doc.devices.push(d);
  const view = firstView(doc);
  if (opts.resizeParent) {
    const parent = view.nodes.find((n) => n.ref === opts.resizeParent?.ref);
    if (parent) {
      parent.width = opts.resizeParent.width;
      parent.height = opts.resizeParent.height;
    }
  }
  view.nodes.push({
    ref: d.id,
    x: position.x,
    y: position.y,
    display: opts.display ?? "faceplate",
    ...(opts.parentRef ? { parentRef: opts.parentRef } : {}),
  });
}

export function updateDevice(
  doc: NetstackDocument,
  id: string,
  patch: Partial<Omit<Device, "id">>,
): boolean {
  const device = doc.devices.find((d) => d.id === id);
  if (!device) return false;
  const target = device as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete target[key];
    else target[key] = value;
  }
  return true;
}

/** Sets how a device is drawn (a view property, not a device property). */
export function setNodeDisplay(
  doc: NetstackDocument,
  ref: string,
  display: ViewNodeDisplay,
): boolean {
  const node = firstView(doc).nodes.find((n) => n.ref === ref);
  if (!node) return false;
  if (node.display !== display) node.display = display;
  return true;
}

/** Exchanges the two endpoints of a link. */
export function swapLink(doc: NetstackDocument, id: string): boolean {
  const link = doc.links.find((l) => l.id === id);
  if (!link) return false;
  const a = link.a;
  link.a = link.b;
  link.b = a;
  return true;
}

/** `name-copy`, `name-copy-2`, ... : first one not in `taken`. */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  let candidate = `${name}-copy`;
  for (let n = 2; taken.has(candidate); n++) candidate = `${name}-copy-${n}`;
  return candidate;
}

/**
 * Duplicates devices (not their links): fresh ids for device and ports (port groups keep their
 * ids, which are only unique per device and match template group ids), a free
 * "-copy" name, and a view node offset by `offset` px. Identity-like data that would collide with
 * the original (hostname, mgmt addresses, serial, asset tag, rack placement) is not copied.
 * Returns the new device ids in the order of `ids`.
 */
export type ResizePortsResult =
  | { ok: true }
  | { ok: false; error: "unknown-device" | ResizeError; portIds?: string[] };

/**
 * Resizes port groups of a device (see `resizePortGroups`). Writes `ports` and `portGroups` only on
 * success, so a failure leaves the draft untouched.
 */
export function resizePorts(
  doc: NetstackDocument,
  deviceId: string,
  resizes: readonly GroupResize[],
  newId: () => string,
): ResizePortsResult {
  const device = doc.devices.find((d) => d.id === deviceId);
  if (!device) return { ok: false, error: "unknown-device" };
  const inUse = portsInUse(doc, deviceId);
  const result = resizePortGroups(
    { ports: clone(device.ports), portGroups: clone(device.portGroups) },
    resizes,
    newId,
    inUse,
  );
  if (!result.ok) {
    return result.portIds
      ? { ok: false, error: result.error, portIds: result.portIds }
      : { ok: false, error: result.error };
  }
  device.ports = result.ports;
  device.portGroups = result.portGroups;
  return { ok: true };
}

export function duplicateDevices(
  doc: NetstackDocument,
  ids: readonly string[],
  newId: () => string,
  offset = 40,
): string[] {
  const view = firstView(doc);
  const taken = new Set(doc.devices.map((d) => d.name));
  const created: string[] = [];
  for (const id of ids) {
    const src = doc.devices.find((d) => d.id === id);
    if (!src) continue;
    const portIds = new Map<string, string>();
    const ports = src.ports.map((p) => {
      const copy = clone(p);
      copy.id = newId();
      portIds.set(p.id, copy.id);
      return copy;
    });
    for (const p of ports) {
      if (p.parentPortId) p.parentPortId = portIds.get(p.parentPortId) ?? p.parentPortId;
    }
    const portGroups = src.portGroups.map((g) => ({
      ...clone(g),
      portIds: g.portIds.map((pid) => portIds.get(pid) ?? pid),
    }));
    const device: Device = {
      ...clone(src),
      id: newId(),
      name: copyName(src.name, taken),
      ports,
      portGroups,
    };
    taken.add(device.name);
    delete device.hostname;
    delete device.mgmt;
    delete device.serial;
    delete device.assetTag;
    delete device.rack;
    if (src.rack) {
      // Same rack, next free slot: never a rack-less device inside the rack node.
      const { groupId, uHeight, face } = src.rack;
      device.rack = {
        groupId,
        uStart: freeRackSlot(doc, groupId, uHeight, undefined, face),
        uHeight,
        face,
      };
    }
    doc.devices.push(device);
    const node = view.nodes.find((n) => n.ref === id);
    view.nodes.push({
      ...(node ? clone(node) : { display: "faceplate" as const }),
      ref: device.id,
      x: (node?.x ?? 0) + offset,
      y: (node?.y ?? 0) + offset,
    });
    created.push(device.id);
  }
  return created;
}

/** Absolute position of a view node (sums parent offsets). */
function absolutePosition(view: View, ref: string): { x: number; y: number } {
  const byRef = new Map(view.nodes.map((n) => [n.ref, n]));
  let x = 0;
  let y = 0;
  const seen = new Set<string>();
  for (
    let n = byRef.get(ref);
    n && !seen.has(n.ref);
    n = n.parentRef ? byRef.get(n.parentRef) : undefined
  ) {
    seen.add(n.ref);
    x += n.x;
    y += n.y;
  }
  return { x, y };
}

/** Ids of `ids` plus every device they host (transitively). */
export function withHostedDevices(
  doc: Pick<NetstackDocument, "devices">,
  ids: Iterable<string>,
): Set<string> {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of doc.devices) {
      if (d.hostId && out.has(d.hostId) && !out.has(d.id)) {
        out.add(d.id);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * Removes devices and everything depending on them: hosted devices, physical links touching them,
 * logical-link endpoints (a logical link left with < 2 endpoints is dropped), view nodes/edges.
 */
export function removeEntities(
  doc: NetstackDocument,
  ids: {
    deviceIds?: Iterable<string>;
    linkIds?: Iterable<string>;
    logicalLinkIds?: Iterable<string>;
    groupIds?: Iterable<string>;
  },
): void {
  const deviceIds = withHostedDevices(doc, ids.deviceIds ?? []);
  const groupIds = new Set(ids.groupIds ?? []);
  for (const id of [...groupIds]) if (!doc.groups.some((g) => g.id === id)) groupIds.delete(id);
  if (groupIds.size > 0) detachGroupContents(doc, groupIds);
  const linkIds = new Set(ids.linkIds ?? []);
  for (const l of doc.links) {
    if (deviceIds.has(l.a.deviceId) || deviceIds.has(l.b.deviceId)) linkIds.add(l.id);
  }

  const links = doc.links.filter((l) => !linkIds.has(l.id));
  if (links.length !== doc.links.length) doc.links = links;
  const devices = doc.devices.filter((d) => !deviceIds.has(d.id));
  if (devices.length !== doc.devices.length) doc.devices = devices;
  if (groupIds.size > 0) doc.groups = doc.groups.filter((g) => !groupIds.has(g.id));

  const explicitLogical = new Set(ids.logicalLinkIds ?? []);
  const removedLogical = new Set<string>();
  const touches = (ll: NetstackDocument["logicalLinks"][number]) =>
    explicitLogical.has(ll.id) ||
    ll.endpoints.some((e) => deviceIds.has(e.deviceId)) ||
    !!ll.memberLinkIds?.some((id) => linkIds.has(id));
  if (doc.logicalLinks.some(touches)) {
    doc.logicalLinks = doc.logicalLinks.flatMap((ll) => {
      if (!touches(ll)) return [ll];
      const endpoints = ll.endpoints.filter((e) => !deviceIds.has(e.deviceId));
      if (explicitLogical.has(ll.id) || endpoints.length < 2) {
        removedLogical.add(ll.id);
        return [];
      }
      const next = { ...ll, endpoints: endpoints as typeof ll.endpoints };
      if (ll.memberLinkIds) {
        const members = ll.memberLinkIds.filter((id) => !linkIds.has(id));
        if (members.length > 0) next.memberLinkIds = members;
        else delete next.memberLinkIds;
      }
      return [next];
    });
  }

  for (const n of doc.networks) {
    if (n.gatewayDeviceId && deviceIds.has(n.gatewayDeviceId)) delete n.gatewayDeviceId;
  }

  for (const view of doc.views) {
    // Children of removed nodes that survive (e.g. non-hosted devices, group contents) keep their
    // absolute position and move to the nearest surviving ancestor.
    const gone = new Set([...deviceIds, ...groupIds]);
    const byRef = new Map(view.nodes.map((n) => [n.ref, n]));
    const survivingParent = (ref: string | undefined): string | undefined => {
      const seen = new Set<string>();
      let p = ref;
      while (p && gone.has(p) && !seen.has(p)) {
        seen.add(p);
        p = byRef.get(p)?.parentRef;
      }
      return p && !gone.has(p) ? p : undefined;
    };
    const absolute = new Map<string, { x: number; y: number }>();
    for (const n of view.nodes) {
      if (!gone.has(n.ref) && n.parentRef && gone.has(n.parentRef)) {
        absolute.set(n.ref, absolutePosition(view, n.ref));
      }
    }
    for (const n of view.nodes) {
      const abs = absolute.get(n.ref);
      if (!abs) continue;
      const parent = survivingParent(n.parentRef);
      const base = parent ? absolutePosition(view, parent) : { x: 0, y: 0 };
      n.x = abs.x - base.x;
      n.y = abs.y - base.y;
      if (parent) n.parentRef = parent;
      else delete n.parentRef;
    }
    const nodes = view.nodes.filter((n) => !gone.has(n.ref));
    if (nodes.length !== view.nodes.length) view.nodes = nodes;
    const goneEdge = (ref: string) => linkIds.has(ref) || removedLogical.has(ref);
    if (view.edges?.some((e) => goneEdge(e.ref))) {
      const edges = view.edges.filter((e) => !goneEdge(e.ref));
      if (edges.length > 0) view.edges = edges;
      else delete view.edges;
    }
  }
}

export function removeDevices(doc: NetstackDocument, ids: Iterable<string>): void {
  removeEntities(doc, { deviceIds: ids });
}

export function removeLinks(doc: NetstackDocument, ids: Iterable<string>): void {
  removeEntities(doc, { linkIds: ids });
}

export function removeGroups(doc: NetstackDocument, ids: Iterable<string>): void {
  removeEntities(doc, { groupIds: ids });
}

export function removeLogicalLinks(doc: NetstackDocument, ids: Iterable<string>): void {
  removeEntities(doc, { logicalLinkIds: ids });
}

/** Physical links whose endpoints are exactly the devices `a` and `b` (either orientation). */
export function linksBetween(doc: Pick<NetstackDocument, "links">, a: string, b: string): Link[] {
  return doc.links.filter(
    (l) => (l.a.deviceId === a && l.b.deviceId === b) || (l.a.deviceId === b && l.b.deviceId === a),
  );
}

export interface NewLogicalLink {
  kind: LogicalLinkKind;
  endpoints: readonly LogicalEndpoint[];
  label?: string;
  properties?: LogicalLink["properties"];
  memberLinkIds?: readonly string[];
  networkId?: string;
}

/**
 * Adds a logical link. Needs at least two endpoints on existing devices; returns false (and
 * changes nothing) otherwise. Empty optional fields are left out.
 */
export function addLogicalLink(doc: NetstackDocument, spec: NewLogicalLink, id: string): boolean {
  if (spec.endpoints.length < 2) return false;
  if (!spec.endpoints.every((e) => doc.devices.some((d) => d.id === e.deviceId))) return false;
  const [first, second, ...rest] = spec.endpoints.map((e) => ({ ...e }));
  if (!first || !second) return false;
  const link: LogicalLink = { id, kind: spec.kind, endpoints: [first, second, ...rest] };
  if (spec.label) link.label = spec.label;
  if (spec.memberLinkIds && spec.memberLinkIds.length > 0)
    link.memberLinkIds = [...spec.memberLinkIds];
  if (spec.properties && Object.keys(spec.properties).length > 0)
    link.properties = clone(spec.properties);
  if (spec.networkId) link.networkId = spec.networkId;
  doc.logicalLinks.push(link);
  return true;
}

/** Patches a logical link; an `undefined` value deletes the key. */
export function updateLogicalLink(
  doc: NetstackDocument,
  id: string,
  patch: Partial<Omit<LogicalLink, "id">>,
): boolean {
  const link = doc.logicalLinks.find((l) => l.id === id);
  if (!link) return false;
  const target = link as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete target[key];
    else target[key] = value;
  }
  return true;
}

/** Shows or hides a layer of the first view. Visible is the default, so showing removes the key. */
export function setLayer(doc: NetstackDocument, layer: keyof ViewLayers, visible: boolean): void {
  const view = firstView(doc);
  if (visible) {
    if (view.layers && layer in view.layers) {
      delete view.layers[layer];
      if (Object.keys(view.layers).length === 0) delete view.layers;
    }
  } else if (view.layers?.[layer] !== false) {
    view.layers = { ...view.layers, [layer]: false };
  }
}

export function connectPorts(
  doc: NetstackDocument,
  a: PortRef,
  b: PortRef,
  cable: Cable | null | undefined,
  id: string,
): ConnectResult {
  const error = connectError(doc, a, b);
  if (error) return { ok: false, error };
  const pa = findPort(doc, a);
  const pb = findPort(doc, b);
  const resolved = cable === undefined && pa && pb ? inferCable(pa, pb) : (cable ?? undefined);
  const link: Link = {
    id,
    a: { deviceId: a.deviceId, portId: a.portId },
    b: { deviceId: b.deviceId, portId: b.portId },
  };
  if (resolved) link.cable = { ...resolved };
  doc.links.push(link);
  return { ok: true, linkId: id };
}

export function updateLink(
  doc: NetstackDocument,
  id: string,
  patch: Partial<Omit<Link, "id" | "a" | "b">>,
): boolean {
  const link = doc.links.find((l) => l.id === id);
  if (!link) return false;
  const target = link as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete target[key];
    else target[key] = value;
  }
  return true;
}

export function moveNodes(
  doc: NetstackDocument,
  positions: Readonly<Record<string, { x: number; y: number }>>,
): void {
  const view = firstView(doc);
  const byRef = new Map(view.nodes.map((n) => [n.ref, n]));
  const known = new Set([...doc.devices.map((d) => d.id), ...doc.groups.map((g) => g.id)]);
  for (const [ref, pos] of Object.entries(positions)) {
    const node = byRef.get(ref);
    if (node) {
      if (node.x !== pos.x) node.x = pos.x;
      if (node.y !== pos.y) node.y = pos.y;
    } else if (known.has(ref)) {
      view.nodes.push({ ref, x: pos.x, y: pos.y });
    }
  }
}

export function setViewport(
  doc: NetstackDocument,
  viewport: { x: number; y: number; zoom: number },
): void {
  const view = firstView(doc);
  const v = view.viewport;
  if (v && v.x === viewport.x && v.y === viewport.y && v.zoom === viewport.zoom) return;
  view.viewport = { x: viewport.x, y: viewport.y, zoom: viewport.zoom };
}

// ---------------------------------------------------------------------------------------------
// Groups, racks and hosting

/** Nearest ancestor group of `id` (following `parentId`) that is not in `gone`; undefined if none. */
function survivingGroup(
  groups: ReadonlyMap<string, Group>,
  id: string | undefined,
  gone: ReadonlySet<string>,
): string | undefined {
  const seen = new Set<string>();
  let p = id;
  while (p && gone.has(p) && !seen.has(p)) {
    seen.add(p);
    p = groups.get(p)?.parentId;
  }
  return p && !gone.has(p) ? p : undefined;
}

/**
 * Semantic part of removing groups: contents stay. Child groups and devices move to the nearest
 * surviving ancestor group (or none); rack placements in a removed group are dropped.
 */
function detachGroupContents(doc: NetstackDocument, gone: ReadonlySet<string>): void {
  const groups = new Map(doc.groups.map((g) => [g.id, g]));
  for (const g of doc.groups) {
    if (gone.has(g.id) || !g.parentId || !gone.has(g.parentId)) continue;
    const parent = survivingGroup(groups, g.parentId, gone);
    if (parent) g.parentId = parent;
    else delete g.parentId;
  }
  for (const d of doc.devices) {
    if (d.groupId && gone.has(d.groupId)) {
      const parent = survivingGroup(groups, d.groupId, gone);
      if (parent) d.groupId = parent;
      else delete d.groupId;
    }
    if (d.rack && gone.has(d.rack.groupId)) {
      // Members of a removed rack join the nearest surviving ancestor, as their nodes do.
      const parent = survivingGroup(groups, d.rack.groupId, gone);
      delete d.rack;
      if (parent) d.groupId = parent;
    }
  }
}

/** Measured sizes of nodes (flow coordinates), used where an op needs real layout sizes. */
export type NodeSizes = Readonly<Record<string, { w: number; h: number; faceplateH?: number }>>;

export interface AddGroupOptions {
  /** View parent: the group this one is dropped into; position is then relative to it. */
  parentRef?: string;
  width: number;
  height: number;
}

/** Adds a group and its view node. When dropped into another group, that group becomes its parent. */
export function addGroup(
  doc: NetstackDocument,
  group: Group,
  position: { x: number; y: number },
  opts: AddGroupOptions,
): void {
  const g: Group = { ...group };
  const parent = opts.parentRef ? doc.groups.find((x) => x.id === opts.parentRef) : undefined;
  if (parent) g.parentId = parent.id;
  else delete g.parentId;
  doc.groups.push(g);
  firstView(doc).nodes.push({
    ref: g.id,
    x: position.x,
    y: position.y,
    width: opts.width,
    height: opts.height,
    ...(parent ? { parentRef: parent.id } : {}),
  });
  // A group dropped into a smaller one makes it (and the groups around it) grow to contain it.
  const view = firstView(doc);
  const seen = new Set<string>();
  for (let p = parent?.id; p && !seen.has(p); p = view.nodes.find((n) => n.ref === p)?.parentRef) {
    seen.add(p);
    const pn = view.nodes.find((n) => n.ref === p);
    // Without an explicit size there is nothing to grow (the real size is not known here).
    if (pn?.width !== undefined && pn.height !== undefined) growHostToFit(doc, p, {});
  }
}

/** Patches a group; an `undefined` value deletes the key. */
export function updateGroup(
  doc: NetstackDocument,
  id: string,
  patch: Partial<Omit<Group, "id">>,
): boolean {
  const group = doc.groups.find((g) => g.id === id);
  if (!group) return false;
  const target = group as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete target[key];
    else target[key] = value;
  }
  return true;
}

/** Writes the size (and optionally the position) of a view node, e.g. from a resize handle. */
export function resizeNode(
  doc: NetstackDocument,
  ref: string,
  rect: { width: number; height: number; x?: number; y?: number },
): boolean {
  const view = firstView(doc);
  const node = view.nodes.find((n) => n.ref === ref);
  if (!node) return false;
  const dx = rect.x === undefined ? 0 : rect.x - node.x;
  const dy = rect.y === undefined ? 0 : rect.y - node.y;
  if (node.width !== rect.width) node.width = rect.width;
  if (node.height !== rect.height) node.height = rect.height;
  if (dx !== 0 || dy !== 0) {
    node.x += dx;
    node.y += dy;
    // Children are relative to the top-left corner: shift them back so they stay where they are.
    for (const c of view.nodes) {
      if (c.parentRef !== ref) continue;
      c.x -= dx;
      c.y -= dy;
    }
  }
  return true;
}

/**
 * Grows (never shrinks) the view node of a host so every child node fits with `GUEST_PAD` to
 * spare. Sizes of children (and of the host when it has no explicit size) come from `sizes`.
 */
export function growHostToFit(doc: NetstackDocument, hostRef: string, sizes: NodeSizes): boolean {
  const view = firstView(doc);
  const host = view.nodes.find((n) => n.ref === hostRef);
  if (!host) return false;
  let width = host.width ?? sizes[hostRef]?.w ?? 0;
  let height = host.height ?? sizes[hostRef]?.h ?? 0;
  let grew = false;
  for (const c of view.nodes) {
    if (c.parentRef !== hostRef) continue;
    const size = c.width !== undefined && c.height !== undefined ? undefined : sizes[c.ref];
    const w = c.width ?? size?.w ?? 0;
    const h = c.height ?? size?.h ?? 0;
    if (c.x + w + GUEST_PAD > width) {
      width = c.x + w + GUEST_PAD;
      grew = true;
    }
    if (c.y + h + GUEST_PAD > height) {
      height = c.y + h + GUEST_PAD;
      grew = true;
    }
  }
  if (grew) {
    host.width = width;
    host.height = height;
  }
  return grew;
}

/**
 * Lowest rack unit `uStart` where `uHeight` units are free on `face` of the rack (ignoring
 * `excludeDeviceId`). When the rack is full the first free slot above its top is returned, so
 * the result is always overlap-free (SEM105 then reports the overflow).
 */
export function freeRackSlot(
  doc: Pick<NetstackDocument, "devices" | "groups">,
  rackId: string,
  uHeight: number,
  excludeDeviceId?: string,
  face: "front" | "rear" = "front",
): number {
  const height = Math.max(1, Math.floor(uHeight));
  const rack = doc.groups.find((g) => g.id === rackId);
  const taken = doc.devices
    .filter((d) => d.id !== excludeDeviceId && d.rack?.groupId === rackId && d.rack.face === face)
    .map((d) => ({
      start: d.rack?.uStart ?? 1,
      end: (d.rack?.uStart ?? 1) + (d.rack?.uHeight ?? 1) - 1,
    }));
  const fits = (start: number) => taken.every((t) => start + height - 1 < t.start || start > t.end);
  const top = rack?.heightU;
  const last = taken.reduce((m, t) => Math.max(m, t.end), 0) + 1;
  for (let u = 1; u <= last; u++) {
    if (top !== undefined && u + height - 1 > top) break;
    if (fits(u)) return u;
  }
  // Does not fit inside the rack: first free slot above everything.
  return last;
}

export interface ReparentOptions {
  /** Sizes for growing a host that receives a guest and for placing it below the host's faceplate. */
  sizes?: NodeSizes;
}

/** Is `ancestor` the node `ref` itself or one of its ancestors in the view? */
function viewAncestorsInclude(view: View, ref: string, ancestor: string): boolean {
  const byRef = new Map(view.nodes.map((n) => [n.ref, n]));
  const seen = new Set<string>();
  for (let p: string | undefined = ref; p && !seen.has(p); p = byRef.get(p)?.parentRef) {
    if (p === ancestor) return true;
    seen.add(p);
  }
  return false;
}

/** Can a device be a guest of `host` (category rules; `guest` may already be hosted)? */
export function canHost(host: Device | undefined, guest: Device | undefined): boolean {
  if (!host || !guest || host.id === guest.id) return false;
  if (!HOST_CATEGORIES.includes(host.category)) return false;
  return GUEST_CATEGORIES.includes(guest.category) || guest.hostId !== undefined;
}

/**
 * Moves a node into `newParentRef` (a group, a host device, or null for the top level) keeping its
 * absolute position `at`, and updates the semantics: device groupId / rack placement / hostId, group
 * parentId. Returns false (and changes nothing) for an unknown ref, an impossible parent (cycle,
 * group inside a device, device that cannot host) or a node without a view node.
 */
export function reparentNode(
  doc: NetstackDocument,
  ref: string,
  newParentRef: string | null,
  at: { x: number; y: number },
  opts: ReparentOptions = {},
): boolean {
  const view = firstView(doc);
  const node = view.nodes.find((n) => n.ref === ref);
  if (!node) return false;
  const device = doc.devices.find((d) => d.id === ref);
  const group = device ? undefined : doc.groups.find((g) => g.id === ref);
  if (!device && !group) return false;

  const parentGroup = newParentRef ? doc.groups.find((g) => g.id === newParentRef) : undefined;
  const parentDevice = newParentRef ? doc.devices.find((d) => d.id === newParentRef) : undefined;
  if (newParentRef !== null && !parentGroup && !parentDevice) return false;
  if (newParentRef !== null) {
    if (!view.nodes.some((n) => n.ref === newParentRef)) return false;
    // Cycle: the new parent is the node itself or lies below it.
    if (viewAncestorsInclude(view, newParentRef, ref)) return false;
    if (group) {
      const seen = new Set<string>();
      for (
        let p = parentGroup?.id;
        p && !seen.has(p);
        p = doc.groups.find((g) => g.id === p)?.parentId
      ) {
        if (p === ref) return false;
        seen.add(p);
      }
    }
  }
  if (group && parentDevice) return false;
  if (device && parentDevice && !canHost(parentDevice, device)) return false;

  // Geometry: relative to the new parent, absolute position preserved.
  const base = newParentRef ? absolutePosition(view, newParentRef) : { x: 0, y: 0 };
  let x = at.x - base.x;
  let y = at.y - base.y;
  if (parentDevice) {
    // Guests live below the host's faceplate and never above / left of it.
    x = Math.max(GUEST_PAD, x);
    y = Math.max((opts.sizes?.[parentDevice.id]?.faceplateH ?? 0) + GUEST_PAD, y);
  }
  node.x = x;
  node.y = y;
  if (newParentRef) node.parentRef = newParentRef;
  else delete node.parentRef;

  if (group) {
    if (parentGroup) group.parentId = parentGroup.id;
    else delete group.parentId;
    return true;
  }
  if (!device) return false;

  delete device.groupId;
  delete device.rack;
  delete device.hostId;
  if (parentDevice) {
    device.hostId = parentDevice.id;
    node.display = "compact";
    growHostToFit(doc, parentDevice.id, opts.sizes ?? {});
  } else if (parentGroup?.kind === "rack") {
    const uHeight = device.formFactor?.rackUnits ?? 1;
    device.rack = {
      groupId: parentGroup.id,
      uStart: freeRackSlot(doc, parentGroup.id, uHeight, device.id),
      uHeight,
      face: "front",
    };
  } else if (parentGroup) {
    device.groupId = parentGroup.id;
  }
  return true;
}

/**
 * Takes a hosted device out of its host: `hostId` is removed and its node moves next to the host
 * (into the host's nearest non-rack group, or the top level). Returns false when it is not hosted.
 */
export function detachFromHost(
  doc: NetstackDocument,
  deviceId: string,
  sizes: NodeSizes = {},
): boolean {
  const device = doc.devices.find((d) => d.id === deviceId);
  if (!device?.hostId) return false;
  const view = firstView(doc);
  const hostId = device.hostId;
  const hostNode = view.nodes.find((n) => n.ref === hostId);
  const hostAbs = hostNode ? absolutePosition(view, hostId) : { x: 0, y: 0 };
  const hostW = hostNode?.width ?? sizes[hostId]?.w ?? 0;
  const node = view.nodes.find((n) => n.ref === deviceId);
  if (!node) {
    delete device.hostId;
    return true;
  }
  let parent = hostNode?.parentRef;
  const byRef = new Map(doc.groups.map((g) => [g.id, g]));
  while (parent && byRef.get(parent)?.kind === "rack") {
    parent = view.nodes.find((n) => n.ref === parent)?.parentRef;
  }
  const at = { x: hostAbs.x + hostW + 24, y: hostAbs.y };
  // A host that survives: the device first leaves it, so the move never re-hosts.
  const target = parent && byRef.has(parent) ? parent : null;
  if (reparentNode(doc, deviceId, target, at)) return true;
  // Whatever happens, the device leaves its host.
  return reparentNode(doc, deviceId, null, at);
}

/**
 * Changes the kind of a group and keeps its members consistent. Rack to something else: members'
 * rack placements become `groupId` and `heightU` is dropped. Something else to rack: members'
 * `groupId` becomes a placement at the lowest free U (hosted devices are left alone).
 */
export function changeGroupKind(doc: NetstackDocument, id: string, kind: GroupKind): boolean {
  const group = doc.groups.find((g) => g.id === id);
  if (!group) return false;
  const wasRack = group.kind === "rack";
  const isRack = kind === "rack";
  group.kind = kind;
  if (wasRack && !isRack) {
    delete group.heightU;
    for (const d of doc.devices) {
      if (d.rack?.groupId !== id) continue;
      delete d.rack;
      d.groupId = id;
    }
  } else if (!wasRack && isRack) {
    for (const d of doc.devices) {
      if (d.groupId !== id || d.hostId) continue;
      const uHeight = d.formFactor?.rackUnits ?? 1;
      delete d.groupId;
      d.rack = {
        groupId: id,
        uStart: freeRackSlot(doc, id, uHeight, d.id),
        uHeight,
        face: "front",
      };
    }
  }
  return true;
}

/** Places a device in a non-rack group (or none) and moves its node to match; false for hosted devices. */
export function setDeviceGroup(
  doc: NetstackDocument,
  deviceId: string,
  groupId: string | null,
): boolean {
  if (groupId !== null && doc.groups.find((g) => g.id === groupId)?.kind === "rack") return false;
  return placeDevice(doc, deviceId, groupId, undefined);
}

export interface RackEdit {
  /** null takes the device out of its rack. */
  groupId?: string | null;
  uStart?: number;
  uHeight?: number;
  face?: "front" | "rear";
}

/**
 * Mounts a device in a rack or edits its placement; the node moves into the rack node (absolute
 * position kept). Choosing another rack picks the lowest free U unless `uStart` is given.
 * False (nothing changed) for hosted devices, unknown ids and non-whole numbers.
 */
export function setDeviceRack(doc: NetstackDocument, deviceId: string, edit: RackEdit): boolean {
  const device = doc.devices.find((d) => d.id === deviceId);
  if (!device || device.hostId) return false;
  const cur = device.rack;
  if (edit.groupId === null) return cur ? placeDevice(doc, deviceId, null, undefined) : false;
  const groupId = edit.groupId ?? cur?.groupId;
  if (!groupId || doc.groups.find((g) => g.id === groupId)?.kind !== "rack") return false;
  const uHeight = edit.uHeight ?? cur?.uHeight ?? device.formFactor?.rackUnits ?? 1;
  const face = edit.face ?? cur?.face ?? "front";
  const whole = (n: number) => Number.isInteger(n) && n >= 1;
  if (!whole(uHeight) || (edit.uStart !== undefined && !whole(edit.uStart))) return false;
  const uStart =
    edit.uStart ??
    (cur && cur.groupId === groupId
      ? cur.uStart
      : freeRackSlot(doc, groupId, uHeight, deviceId, face));
  return placeDevice(doc, deviceId, groupId, { groupId, uStart, uHeight, face });
}

/**
 * Shared by setDeviceGroup / setDeviceRack: `rack` and `groupId` stay exclusive and the node's
 * parent agrees with them. With a target node the device is reparented into it; without one (or
 * with no target) a node parented to some group moves to the top level, absolute position kept.
 */
function placeDevice(
  doc: NetstackDocument,
  deviceId: string,
  groupId: string | null,
  rack: Device["rack"] | undefined,
): boolean {
  const device = doc.devices.find((d) => d.id === deviceId);
  if (!device || device.hostId) return false;
  if (groupId !== null && !doc.groups.some((g) => g.id === groupId)) return false;
  const view = firstView(doc);
  const node = view.nodes.find((n) => n.ref === deviceId);
  if (node) {
    const abs = absolutePosition(view, deviceId);
    const targetNode = groupId !== null && view.nodes.some((n) => n.ref === groupId);
    const parentIsGroup =
      node.parentRef !== undefined && doc.groups.some((g) => g.id === node.parentRef);
    if (targetNode) {
      if (node.parentRef !== groupId) reparentNode(doc, deviceId, groupId, abs);
    } else if (parentIsGroup) {
      reparentNode(doc, deviceId, null, abs);
    }
  }
  if (rack) {
    delete device.groupId;
    const c = device.rack;
    if (
      !(
        c &&
        c.groupId === rack.groupId &&
        c.uStart === rack.uStart &&
        c.uHeight === rack.uHeight &&
        c.face === rack.face
      )
    )
      device.rack = { ...rack };
  } else {
    delete device.rack;
    if (groupId === null) delete device.groupId;
    else if (device.groupId !== groupId) device.groupId = groupId;
  }
  return true;
}
