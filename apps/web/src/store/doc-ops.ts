import type {
  Cable,
  Device,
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
  },
): void {
  const deviceIds = withHostedDevices(doc, ids.deviceIds ?? []);
  const linkIds = new Set(ids.linkIds ?? []);
  for (const l of doc.links) {
    if (deviceIds.has(l.a.deviceId) || deviceIds.has(l.b.deviceId)) linkIds.add(l.id);
  }

  const links = doc.links.filter((l) => !linkIds.has(l.id));
  if (links.length !== doc.links.length) doc.links = links;
  const devices = doc.devices.filter((d) => !deviceIds.has(d.id));
  if (devices.length !== doc.devices.length) doc.devices = devices;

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
    // Children of removed nodes that survive (e.g. non-hosted devices) keep their absolute position.
    const gone = new Set(deviceIds);
    for (const n of view.nodes) {
      if (!gone.has(n.ref) && n.parentRef && gone.has(n.parentRef)) {
        const abs = absolutePosition(view, n.ref);
        n.x = abs.x;
        n.y = abs.y;
        delete n.parentRef;
      }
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
