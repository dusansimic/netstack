import type {
  Cable,
  Device,
  EdgeRouting,
  Group,
  NetstackDocument,
  Port,
  View,
  ViewNodeDisplay,
} from "@netstack/format";
import type { Edge, Node } from "@xyflow/react";
import { cableColor, linkSpeedMbps, strokeWidthForSpeed } from "@/canvas/cable-style";
import { type Faceplate, faceplateFor } from "@/canvas/faceplate";

/** Pure document -> React Flow mapping. Only React Flow *types* are imported here. */

export interface LinkedPort {
  linkId: string;
  peerDeviceId: string;
  peerPortId: string;
  /** "device:port" of the other end. */
  peerLabel: string;
}

export type DeviceNodeData = {
  device: Device;
  display: ViewNodeDisplay;
  faceplate: Faceplate;
  /** Linked ports of this device by port id. */
  linked: Record<string, LinkedPort>;
  /** True when the view stores an explicit size (hosts, groups). */
  sized: boolean;
};
export type GroupNodeData = { group: Group };
export type DeviceFlowNode = Node<DeviceNodeData, "device">;
export type GroupFlowNode = Node<GroupNodeData, "group">;
export type FlowNode = DeviceFlowNode | GroupFlowNode;

export type CableEdgeData = {
  linkId: string;
  cable: Cable | undefined;
  color: string;
  width: number;
  speedMbps: number | undefined;
  routing: EdgeRouting;
  /** "devA:portX ↔ devB:portY · cat6 · 2 m" */
  label: string;
};
export type CableFlowEdge = Edge<CableEdgeData, "cable">;
export type FlowEdge = CableFlowEdge;

/**
 * Stacking: groups (0) < cables (React Flow draws edges at 1) < devices (2). Devices cover the
 * cables that run behind them, so a cable never intercepts clicks on a device header.
 */
export const DEVICE_Z = 2;

export interface DocToNodesOptions {
  /** Render group view nodes (default true). */
  includeGroups?: boolean;
  /** Display mode for view nodes without `display` (default "faceplate"). */
  defaultDisplay?: ViewNodeDisplay;
}
export interface DocToEdgesOptions {
  defaultRouting?: EdgeRouting;
}

export function getView(doc: NetstackDocument, viewId?: string): View {
  return (viewId ? doc.views.find((v) => v.id === viewId) : undefined) ?? doc.views[0];
}

export interface DocIndex {
  devices: Map<string, Device>;
  groups: Map<string, Group>;
  ports: Map<string, Port>; // key: deviceId\0portId
  /** Linked ports by device id. */
  linked: Map<string, Record<string, LinkedPort>>;
}

export const portKey = (deviceId: string, portId: string) => `${deviceId}\u0000${portId}`;

const indexCache = new WeakMap<NetstackDocument, DocIndex>();

/** Lookup tables for one document version (cached: documents are immutable). */
export function indexDocument(doc: NetstackDocument): DocIndex {
  const cached = indexCache.get(doc);
  if (cached) return cached;
  const devices = new Map(doc.devices.map((d) => [d.id, d]));
  const groups = new Map(doc.groups.map((g) => [g.id, g]));
  const ports = new Map<string, Port>();
  for (const d of doc.devices) for (const p of d.ports) ports.set(portKey(d.id, p.id), p);
  const linked = new Map<string, Record<string, LinkedPort>>();
  const label = (deviceId: string, portId: string) =>
    `${devices.get(deviceId)?.name ?? deviceId}:${ports.get(portKey(deviceId, portId))?.name ?? portId}`;
  const add = (self: { deviceId: string; portId: string }, peer: typeof self, linkId: string) => {
    let rec = linked.get(self.deviceId);
    if (!rec) {
      rec = {};
      linked.set(self.deviceId, rec);
    }
    rec[self.portId] = {
      linkId,
      peerDeviceId: peer.deviceId,
      peerPortId: peer.portId,
      peerLabel: label(peer.deviceId, peer.portId),
    };
  };
  for (const l of doc.links) {
    add(l.a, l.b, l.id);
    add(l.b, l.a, l.id);
  }
  const index = { devices, groups, ports, linked };
  indexCache.set(doc, index);
  return index;
}

const EMPTY: Record<string, LinkedPort> = {};

export function docToNodes(
  doc: NetstackDocument,
  viewId?: string,
  opts: DocToNodesOptions = {},
): FlowNode[] {
  const view = getView(doc, viewId);
  const index = indexDocument(doc);
  const includeGroups = opts.includeGroups ?? true;
  const defaultDisplay = opts.defaultDisplay ?? "faceplate";
  const present = new Set(
    view.nodes
      .filter((n) => index.devices.has(n.ref) || (includeGroups && index.groups.has(n.ref)))
      .map((n) => n.ref),
  );

  const nodes: FlowNode[] = [];
  for (const vn of view.nodes) {
    const parentId = vn.parentRef && present.has(vn.parentRef) ? vn.parentRef : undefined;
    const size = {
      ...(vn.width !== undefined ? { width: vn.width } : {}),
      ...(vn.height !== undefined ? { height: vn.height } : {}),
    };
    const device = index.devices.get(vn.ref);
    if (device) {
      const display = vn.display ?? defaultDisplay;
      const linked = index.linked.get(device.id) ?? EMPTY;
      const faceplate = faceplateFor(device, display, new Set(Object.keys(linked)));
      nodes.push({
        id: device.id,
        type: "device",
        zIndex: DEVICE_Z,
        position: { x: vn.x, y: vn.y },
        ...(parentId ? { parentId } : {}),
        ...(parentId && device.hostId === parentId ? { extent: "parent" as const } : {}),
        ...size,
        // Known exactly from the faceplate layout: lets React Flow fit the view and cull nodes
        // before they have been measured.
        ...(Object.keys(size).length === 0
          ? { initialWidth: faceplate.width, initialHeight: faceplate.height }
          : {}),
        data: {
          device,
          display,
          faceplate,
          linked,
          sized: vn.width !== undefined || vn.height !== undefined,
        },
      });
      continue;
    }
    const group = index.groups.get(vn.ref);
    if (group && includeGroups) {
      nodes.push({
        id: group.id,
        type: "group",
        position: { x: vn.x, y: vn.y },
        ...(parentId ? { parentId } : {}),
        ...size,
        data: { group },
      });
    }
  }
  return nodes;
}

function cableLabel(index: DocIndex, link: NetstackDocument["links"][number]): string {
  const end = (e: { deviceId: string; portId: string }) =>
    `${index.devices.get(e.deviceId)?.name ?? e.deviceId}:${index.ports.get(portKey(e.deviceId, e.portId))?.name ?? e.portId}`;
  let text = `${end(link.a)} ↔ ${end(link.b)}`;
  if (link.cable) text += ` · ${link.cable.category ?? link.cable.medium}`;
  if (link.cable?.lengthM !== undefined) text += ` · ${link.cable.lengthM} m`;
  return text;
}

export function docToEdges(
  doc: NetstackDocument,
  viewId?: string,
  opts: DocToEdgesOptions = {},
): CableFlowEdge[] {
  const view = getView(doc, viewId);
  const index = indexDocument(doc);
  const inView = new Set(view.nodes.map((n) => n.ref));
  const viewEdges = new Map((view.edges ?? []).map((e) => [e.ref, e]));
  const edges: CableFlowEdge[] = [];
  for (const link of doc.links) {
    if (!inView.has(link.a.deviceId) || !inView.has(link.b.deviceId)) continue;
    if (!index.devices.has(link.a.deviceId) || !index.devices.has(link.b.deviceId)) continue;
    const ve = viewEdges.get(link.id);
    const speed = linkSpeedMbps(
      link,
      index.ports.get(portKey(link.a.deviceId, link.a.portId)),
      index.ports.get(portKey(link.b.deviceId, link.b.portId)),
    );
    edges.push({
      id: link.id,
      type: "cable",
      source: link.a.deviceId,
      sourceHandle: link.a.portId,
      target: link.b.deviceId,
      targetHandle: link.b.portId,
      data: {
        linkId: link.id,
        cable: link.cable,
        color: ve?.color ?? cableColor(link.cable),
        width: strokeWidthForSpeed(speed),
        speedMbps: speed,
        routing: ve?.routing ?? opts.defaultRouting ?? "smoothstep",
        label: cableLabel(index, link),
      },
    });
  }
  return edges;
}

// ---------------------------------------------------------------------------------------------
// Reuse of unchanged flow elements, so a document change only re-renders what actually changed.

const sameLinked = (a: Record<string, LinkedPort>, b: Record<string, LinkedPort>) => {
  if (a === b) return true;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => {
    const x = a[k];
    const y = b[k];
    return (
      !!x &&
      !!y &&
      x.linkId === y.linkId &&
      x.peerLabel === y.peerLabel &&
      x.peerPortId === y.peerPortId
    );
  });
};

function sameNode(prev: FlowNode, next: FlowNode): boolean {
  if (
    prev.type !== next.type ||
    prev.parentId !== next.parentId ||
    prev.extent !== next.extent ||
    prev.position.x !== next.position.x ||
    prev.position.y !== next.position.y ||
    prev.width !== next.width ||
    prev.height !== next.height
  )
    return false;
  if (prev.type === "device" && next.type === "device") {
    const a = prev.data;
    const b = next.data;
    return (
      a.device === b.device &&
      a.display === b.display &&
      a.sized === b.sized &&
      a.faceplate === b.faceplate &&
      sameLinked(a.linked, b.linked)
    );
  }
  if (prev.type === "group" && next.type === "group") return prev.data.group === next.data.group;
  return false;
}

/**
 * New nodes from the document, keeping React Flow's own state (`measured`, `selected`, `dragging`)
 * by id; elements that did not change keep their previous object identity.
 */
export function mergeNodes(prev: readonly FlowNode[], next: readonly FlowNode[]): FlowNode[] {
  const byId = new Map(prev.map((n) => [n.id, n]));
  return next.map((n) => {
    const old = byId.get(n.id);
    if (!old) return n;
    if (sameNode(old, n)) return old;
    return {
      ...n,
      ...(old.measured ? { measured: old.measured } : {}),
      ...(old.selected !== undefined ? { selected: old.selected } : {}),
      ...(old.dragging !== undefined ? { dragging: old.dragging } : {}),
    } as FlowNode;
  });
}

export function mergeEdges(prev: readonly FlowEdge[], next: readonly FlowEdge[]): FlowEdge[] {
  const byId = new Map(prev.map((e) => [e.id, e]));
  return next.map((e) => {
    const old = byId.get(e.id);
    if (!old) return e;
    const a = old.data;
    const b = e.data;
    const same =
      old.source === e.source &&
      old.target === e.target &&
      old.sourceHandle === e.sourceHandle &&
      old.targetHandle === e.targetHandle &&
      !!a &&
      !!b &&
      a.cable === b.cable &&
      a.color === b.color &&
      a.width === b.width &&
      a.routing === b.routing &&
      a.label === b.label;
    if (same) return old;
    return { ...e, ...(old.selected !== undefined ? { selected: old.selected } : {}) };
  });
}
