import type {
  Cable,
  Device,
  Link,
  NetstackDocument,
  PortRef,
  View,
  ViewNodeDisplay,
} from "@netstack/format";
import { inferCable } from "@/canvas/cable-style";
import { portKey } from "./mapping";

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
}

export function addDevice(
  doc: NetstackDocument,
  device: Device,
  position: { x: number; y: number },
  opts: AddDeviceOptions = {},
): void {
  const d: Device = { ...device };
  if (opts.hostId) d.hostId = opts.hostId;
  doc.devices.push(d);
  firstView(doc).nodes.push({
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
  ids: { deviceIds?: Iterable<string>; linkIds?: Iterable<string> },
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

  const touches = (ll: NetstackDocument["logicalLinks"][number]) =>
    ll.endpoints.some((e) => deviceIds.has(e.deviceId)) ||
    !!ll.memberLinkIds?.some((id) => linkIds.has(id));
  if (doc.logicalLinks.some(touches)) {
    doc.logicalLinks = doc.logicalLinks.flatMap((ll) => {
      if (!touches(ll)) return [ll];
      const endpoints = ll.endpoints.filter((e) => !deviceIds.has(e.deviceId));
      if (endpoints.length < 2) return [];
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
    if (view.edges?.some((e) => linkIds.has(e.ref))) {
      const edges = view.edges.filter((e) => !linkIds.has(e.ref));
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
