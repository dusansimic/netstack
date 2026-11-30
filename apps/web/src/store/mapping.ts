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
import { LOGICAL_HANDLE, logicalStyle } from "@/canvas/logical-style";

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

export type LogicalEdgeData = {
  /** The logical link this edge draws (a star link has several edges). */
  logicalLinkId: string;
  kind: string;
  color: string;
  dash: string;
  routing: EdgeRouting;
  /** Link label, else "kind · protocol". */
  label: string;
};
export type LogicalFlowEdge = Edge<LogicalEdgeData, "logical">;
export type FlowEdge = CableFlowEdge | LogicalFlowEdge;

/** The id of the document entity a flow edge stands for (physical link or logical link). */
export const edgeEntity = (e: FlowEdge): { kind: "link" | "logical"; id: string } =>
  e.type === "logical"
    ? { kind: "logical", id: e.data?.logicalLinkId ?? e.id }
    : { kind: "link", id: e.id };

export type Layer = "physical" | "logical" | "hosting";
export const LAYERS: readonly Layer[] = ["physical", "logical", "hosting"];

/** Layers default to visible when the view does not say otherwise. */
export const layerVisible = (view: Pick<View, "layers">, layer: Layer): boolean =>
  view.layers?.[layer] !== false;

/**
 * Stacking: groups (0) < cables (React Flow draws edges at 1) < devices (2). Devices cover the
 * cables that run behind them, so a cable never intercepts clicks on a device header.
 */
export const DEVICE_Z = 2;
/**
 * Groups sit far below cables and devices; nested groups are one step above their parent so a
 * nested group stays clickable. (React Flow adds 1000 to a selected node: it then lands at its
 * depth, still not above devices, which are children or sit at DEVICE_Z.)
 */
export const GROUP_Z_BASE = -1000;

/** Number of group view nodes above `ref` (0 for a top-level group). */
function groupDepth(parents: ReadonlyMap<string, string | undefined>, ref: string): number {
  let depth = 0;
  const seen = new Set([ref]);
  for (let p = parents.get(ref); p && !seen.has(p); p = parents.get(p)) {
    seen.add(p);
    depth++;
  }
  return depth;
}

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
  const hideHosted = !layerVisible(view, "hosting");
  const present = new Set(
    view.nodes
      .filter((n) => index.devices.has(n.ref) || (includeGroups && index.groups.has(n.ref)))
      .map((n) => n.ref),
  );

  const parentOf = new Map(view.nodes.map((n) => [n.ref, n.parentRef]));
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
        // Hosting layer off: guests (hosted, and drawn inside their host) disappear.
        ...(hideHosted && parentId && device.hostId === parentId ? { hidden: true } : {}),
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
        zIndex: GROUP_Z_BASE + groupDepth(parentOf, group.id),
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

/** Devices hidden because the hosting layer is off (guests drawn inside their host). */
function hiddenDevices(doc: NetstackDocument, view: View): Set<string> {
  const out = new Set<string>();
  if (layerVisible(view, "hosting")) return out;
  const parents = new Map(view.nodes.map((n) => [n.ref, n.parentRef]));
  for (const d of doc.devices) {
    if (d.hostId && parents.get(d.id) === d.hostId) out.add(d.id);
  }
  return out;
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
  const hidden = hiddenDevices(doc, view);
  const showPhysical = layerVisible(view, "physical");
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
      ...(!showPhysical || hidden.has(link.a.deviceId) || hidden.has(link.b.deviceId)
        ? { hidden: true }
        : {}),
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

/** Edge id for endpoint `i` of a logical link: the link id itself for the usual two endpoints. */
export const logicalEdgeId = (linkId: string, i: number, endpoints: number) =>
  endpoints <= 2 ? linkId : `${linkId}#${i}`;

/**
 * Logical links as edges between their devices (handle `__logical`). A link with more than two
 * endpoints is drawn as a star from its first endpoint, one edge (`<id>#<i>`) per other endpoint.
 */
export function docToLogicalEdges(
  doc: NetstackDocument,
  viewId?: string,
  opts: DocToEdgesOptions = {},
): LogicalFlowEdge[] {
  const view = getView(doc, viewId);
  const index = indexDocument(doc);
  const inView = new Set(view.nodes.map((n) => n.ref));
  const viewEdges = new Map((view.edges ?? []).map((e) => [e.ref, e]));
  const hidden = hiddenDevices(doc, view);
  const showLogical = layerVisible(view, "logical");
  const drawable = (id: string) => inView.has(id) && index.devices.has(id);
  const edges: LogicalFlowEdge[] = [];
  for (const link of doc.logicalLinks) {
    const [first, ...rest] = link.endpoints;
    if (!drawable(first.deviceId)) continue;
    const ve = viewEdges.get(link.id);
    const style = logicalStyle(link.kind);
    const protocol = link.properties?.protocol;
    const label =
      link.label ?? (typeof protocol === "string" ? `${link.kind} · ${protocol}` : link.kind);
    rest.forEach((end, i) => {
      if (!drawable(end.deviceId)) return;
      edges.push({
        id: logicalEdgeId(link.id, i + 1, link.endpoints.length),
        type: "logical",
        source: first.deviceId,
        sourceHandle: LOGICAL_HANDLE,
        target: end.deviceId,
        targetHandle: LOGICAL_HANDLE,
        ...(!showLogical || hidden.has(first.deviceId) || hidden.has(end.deviceId)
          ? { hidden: true }
          : {}),
        data: {
          logicalLinkId: link.id,
          kind: link.kind,
          color: ve?.color ?? style.color,
          dash: style.dash,
          routing: ve?.routing ?? opts.defaultRouting ?? "bezier",
          label,
        },
      });
    });
  }
  return edges;
}

/** Cables then logical links (drawn above the cables). */
export function docToFlowEdges(
  doc: NetstackDocument,
  viewId?: string,
  opts: DocToEdgesOptions = {},
): FlowEdge[] {
  return [...docToEdges(doc, viewId, opts), ...docToLogicalEdges(doc, viewId, opts)];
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
    prev.zIndex !== next.zIndex ||
    !!prev.hidden !== !!next.hidden ||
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

function sameEdgeData(a: FlowEdge, b: FlowEdge): boolean {
  if (a.type === "cable" && b.type === "cable") {
    const x = a.data;
    const y = b.data;
    return (
      !!x &&
      !!y &&
      x.cable === y.cable &&
      x.color === y.color &&
      x.width === y.width &&
      x.routing === y.routing &&
      x.label === y.label
    );
  }
  if (a.type === "logical" && b.type === "logical") {
    const x = a.data;
    const y = b.data;
    return (
      !!x &&
      !!y &&
      x.logicalLinkId === y.logicalLinkId &&
      x.kind === y.kind &&
      x.color === y.color &&
      x.dash === y.dash &&
      x.routing === y.routing &&
      x.label === y.label
    );
  }
  return false;
}

export function mergeEdges(prev: readonly FlowEdge[], next: readonly FlowEdge[]): FlowEdge[] {
  const byId = new Map(prev.map((e) => [e.id, e]));
  return next.map((e) => {
    const old = byId.get(e.id);
    if (!old) return e;
    const same =
      old.type === e.type &&
      old.source === e.source &&
      old.target === e.target &&
      old.sourceHandle === e.sourceHandle &&
      old.targetHandle === e.targetHandle &&
      !!old.hidden === !!e.hidden &&
      sameEdgeData(old, e);
    if (same) return old;
    return { ...e, ...(old.selected !== undefined ? { selected: old.selected } : {}) } as FlowEdge;
  });
}
