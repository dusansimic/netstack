import type {
  Device,
  Group,
  Link,
  LogicalLink,
  NetstackDocument,
  Network,
  View,
  ViewEdge,
  ViewNode,
} from "@netstack/format";
import {
  createDocument,
  FORMAT_VERSION,
  validateSchema,
  validateSemantics,
} from "@netstack/format";
import { copyName, firstView, freeRackSlot, withHostedDevices } from "./doc-ops";

/**
 * Copy / paste of a part of a document. Pure: no store, no DOM.
 *
 * A fragment is a self-contained slice of a document (devices with their ports, groups, the cables
 * and logical links between them, view nodes). It still carries the ORIGINAL ids; `pasteFragment`
 * gives every pasted entity a fresh id and rewrites every reference between them.
 */

/** Deep copy of JSON data; works on immer drafts (structuredClone does not). */
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const FRAGMENT_KIND = "netstack-fragment";
/** Canvas grid the pasted root nodes snap to when pasted at a pointer position. */
export const PASTE_GRID = 8;
/** Distance of an in-place paste (Ctrl+D, Ctrl+V without a pointer on the canvas). */
export const PASTE_OFFSET = 40;
/** Clipboard text above this size is not even parsed. */
const MAX_FRAGMENT_CHARS = 32 * 1024 * 1024;

/** Where a root node used to hang when its parent is not part of the fragment. */
export interface NodeOrigin {
  parentRef: string;
  /** Position relative to that parent. */
  x: number;
  y: number;
}

export interface Fragment {
  kind: typeof FRAGMENT_KIND;
  formatVersion: string;
  sourceDocumentId: string;
  devices: Device[];
  links: Link[];
  logicalLinks: LogicalLink[];
  groups: Group[];
  /**
   * View nodes of the copied devices and groups. Nodes whose parent is in the fragment keep their
   * parent-relative position and `parentRef`; all others are root nodes with an ABSOLUTE position.
   */
  viewNodes: ViewNode[];
  viewEdges: ViewEdge[];
  /** Networks referenced by the fragment (without IPAM data and gateway), for pasting elsewhere. */
  networks: Network[];
  /** Original container of root nodes that were nested in something that is not copied. */
  origins: Record<string, NodeOrigin>;
}

export interface FragmentSelection {
  deviceIds: readonly string[];
  groupIds: readonly string[];
  /** Cables and logical links are implied by their devices; accepted for convenience only. */
  linkIds?: readonly string[];
  logicalLinkIds?: readonly string[];
}

export const isEmptyFragment = (f: Pick<Fragment, "devices" | "groups">): boolean =>
  f.devices.length === 0 && f.groups.length === 0;

/** Absolute position of a view node (sums parent offsets). */
function absolutePosition(
  byRef: ReadonlyMap<string, ViewNode>,
  ref: string,
): { x: number; y: number } {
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

/** Network ids a device refers to (port VLANs, management network). */
function deviceNetworkIds(d: Device): string[] {
  const out: string[] = [];
  for (const p of d.ports) {
    if (p.vlan?.untaggedNetworkId) out.push(p.vlan.untaggedNetworkId);
    if (p.vlan?.taggedNetworkIds) out.push(...p.vlan.taggedNetworkIds);
  }
  if (d.mgmt?.networkId) out.push(d.mgmt.networkId);
  return out;
}

/**
 * Collects what the selection stands for: the selected devices and groups, everything inside a
 * selected group (child groups, devices in them or in their racks), every device a selected host
 * carries, the cables between collected devices and the logical links whose endpoints are all
 * collected.
 */
export function extractFragment(doc: NetstackDocument, selection: FragmentSelection): Fragment {
  const view = firstView(doc);
  const byRef = new Map(view.nodes.map((n) => [n.ref, n]));

  const groupIds = new Set(selection.groupIds.filter((id) => doc.groups.some((g) => g.id === id)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of doc.groups) {
      if (g.parentId && groupIds.has(g.parentId) && !groupIds.has(g.id)) {
        groupIds.add(g.id);
        grew = true;
      }
    }
  }
  const seed = new Set(selection.deviceIds.filter((id) => doc.devices.some((d) => d.id === id)));
  for (const d of doc.devices) {
    if (
      (d.groupId && groupIds.has(d.groupId)) ||
      (d.rack?.groupId && groupIds.has(d.rack.groupId))
    ) {
      seed.add(d.id);
    }
  }
  const deviceIds = withHostedDevices(doc, seed);

  const devices = doc.devices.filter((d) => deviceIds.has(d.id)).map((d) => clone(d));
  const groups = doc.groups.filter((g) => groupIds.has(g.id)).map((g) => clone(g));
  const links = doc.links
    .filter((l) => deviceIds.has(l.a.deviceId) && deviceIds.has(l.b.deviceId))
    .map((l) => clone(l));
  const linkIds = new Set(links.map((l) => l.id));
  const logicalLinks = doc.logicalLinks
    .filter((ll) => ll.endpoints.every((e) => deviceIds.has(e.deviceId)))
    .map((ll) => {
      const copy = clone(ll);
      if (copy.memberLinkIds) {
        const members = copy.memberLinkIds.filter((id) => linkIds.has(id));
        if (members.length > 0) copy.memberLinkIds = members;
        else delete copy.memberLinkIds;
      }
      return copy;
    });

  const viewNodes: ViewNode[] = [];
  const origins: Record<string, NodeOrigin> = {};
  for (const n of view.nodes) {
    if (!deviceIds.has(n.ref) && !groupIds.has(n.ref)) continue;
    const node = clone(n);
    if (n.parentRef && (deviceIds.has(n.parentRef) || groupIds.has(n.parentRef))) {
      viewNodes.push(node);
      continue;
    }
    if (n.parentRef) origins[n.ref] = { parentRef: n.parentRef, x: n.x, y: n.y };
    const abs = absolutePosition(byRef, n.ref);
    delete node.parentRef;
    node.x = abs.x;
    node.y = abs.y;
    viewNodes.push(node);
  }
  const edgeRefs = new Set([...linkIds, ...logicalLinks.map((l) => l.id)]);
  const viewEdges = (view.edges ?? []).filter((e) => edgeRefs.has(e.ref)).map((e) => clone(e));

  const netIds = new Set(devices.flatMap(deviceNetworkIds));
  for (const ll of logicalLinks) if (ll.networkId) netIds.add(ll.networkId);
  const networks = doc.networks
    .filter((n) => netIds.has(n.id))
    .map((n) => {
      // IPAM data and the gateway belong to this document; never copied.
      const copy = clone(n) as Network & { addresses?: unknown; ranges?: unknown };
      delete copy.addresses;
      delete copy.ranges;
      delete copy.gatewayDeviceId;
      return copy;
    });

  return {
    kind: FRAGMENT_KIND,
    formatVersion: doc.formatVersion || FORMAT_VERSION,
    sourceDocumentId: doc.document.id,
    devices,
    links,
    logicalLinks,
    groups,
    viewNodes,
    viewEdges,
    networks,
    origins,
  };
}

export interface PasteOptions {
  newId: () => string;
  /**
   * Flow position of the top-left corner of the fragment's bounding box (paste at the pointer).
   * Pasting at a position never keeps references to containers outside the fragment.
   */
  at?: { x: number; y: number };
  /** In-place paste: every root node moves by this many px down-right (default 40). */
  offset?: number;
}

export interface PasteResult {
  deviceIds: string[];
  groupIds: string[];
  linkIds: string[];
  logicalLinkIds: string[];
  /** Pasted devices / groups that are not nested in another pasted node: the new selection. */
  rootDeviceIds: string[];
  rootGroupIds: string[];
  /** Original device id to pasted device id. */
  deviceIdMap: ReadonlyMap<string, string>;
}

const EMPTY_RESULT = (): PasteResult => ({
  deviceIds: [],
  groupIds: [],
  linkIds: [],
  logicalLinkIds: [],
  rootDeviceIds: [],
  rootGroupIds: [],
  deviceIdMap: new Map(),
});

/** `name` itself when free, else the next free "name-copy" variant. Marks the result as taken. */
function uniqueName(name: string, taken: Set<string>): string {
  const result = taken.has(name) ? copyName(name, taken) : name;
  taken.add(result);
  return result;
}

/**
 * Adds a copy of `fragment` to the document (a mutable draft) and returns what was created.
 *
 * - Every device, port, group, cable and logical link gets a fresh id and all references between
 *   them are rewritten. References to entities that are not in the fragment are dropped (a device
 *   whose group was not copied lands at the top level without rack placement; a guest whose host
 *   was not copied loses `hostId` but stays `virtual`) ...
 * - ... except for an in-place paste (`offset`, no `at`) into the document the fragment came from:
 *   containers outside the fragment (group, rack, host, parent node) that still exist are kept, so
 *   Ctrl+D of a VM keeps it in its host and of a switch keeps it in its rack (next free slot).
 * - Names stay unique ("-copy" suffixes). Per-instance data (hostname, management addresses,
 *   serial, asset tag, rack slot) is not copied; the management network is.
 * - Networks: references to networks that exist in the target are kept. In the document the
 *   fragment came from, references to deleted networks are dropped. In another document
 *   referenced networks are copied (same id and name, no IPAM data, no gateway). IPAM address
 *   assignments are never copied.
 */
export function pasteFragment(
  doc: NetstackDocument,
  fragment: Fragment,
  opts: PasteOptions,
): PasteResult {
  const { newId } = opts;
  const result = EMPTY_RESULT();
  if (isEmptyFragment(fragment)) return result;
  const view = firstView(doc);
  const sameDoc = fragment.sourceDocumentId === doc.document.id;
  const inPlace = !opts.at && sameDoc;

  const fragDevices = new Set(fragment.devices.map((d) => d.id));
  const fragGroups = new Set(fragment.groups.map((g) => g.id));
  const groupMap = new Map(fragment.groups.map((g) => [g.id, newId()]));
  const deviceMap = new Map(fragment.devices.map((d) => [d.id, newId()]));
  const portMaps = new Map<string, Map<string, string>>();
  for (const d of fragment.devices) {
    portMaps.set(d.id, new Map(d.ports.map((p) => [p.id, newId()])));
  }
  const linkMap = new Map(fragment.links.map((l) => [l.id, newId()]));
  const logicalMap = new Map(fragment.logicalLinks.map((l) => [l.id, newId()]));
  const nodeMap = new Map<string, string>([...groupMap, ...deviceMap]);

  // --- networks ---
  const existingNetworks = new Set(doc.networks.map((n) => n.id));
  if (!sameDoc) {
    for (const n of fragment.networks) {
      if (existingNetworks.has(n.id)) continue;
      const copy = clone(n) as Network & { addresses?: unknown; ranges?: unknown };
      delete copy.addresses;
      delete copy.ranges;
      delete copy.gatewayDeviceId;
      doc.networks.push(copy);
      existingNetworks.add(n.id);
    }
  }
  const network = (id: string | undefined) => (id && existingNetworks.has(id) ? id : undefined);

  // --- containers outside the fragment that an in-place paste may keep ---
  const keepGroup = (id: string | undefined) =>
    inPlace && id && !fragGroups.has(id) && doc.groups.some((g) => g.id === id) ? id : undefined;
  const keepHost = (id: string | undefined) =>
    inPlace && id && !fragDevices.has(id) && doc.devices.some((d) => d.id === id) ? id : undefined;
  const viewRefs = new Set(view.nodes.map((n) => n.ref));
  const keepParentRef = (ref: string): NodeOrigin | undefined => {
    const o = fragment.origins[ref];
    return inPlace && o && viewRefs.has(o.parentRef) ? o : undefined;
  };

  // --- positions ---
  const nodeByRef = new Map(fragment.viewNodes.map((n) => [n.ref, n]));
  const isRoot = (ref: string) => {
    const p = nodeByRef.get(ref)?.parentRef;
    return !p || !nodeMap.has(p);
  };
  const rootNodes = fragment.viewNodes.filter((n) => nodeMap.has(n.ref) && isRoot(n.ref));
  let dx = opts.offset ?? PASTE_OFFSET;
  let dy = dx;
  if (opts.at && rootNodes.length > 0) {
    dx = opts.at.x - Math.min(...rootNodes.map((n) => n.x));
    dy = opts.at.y - Math.min(...rootNodes.map((n) => n.y));
  }
  const snap = (v: number) => (opts.at ? Math.round(v / PASTE_GRID) * PASTE_GRID : v);

  // --- groups ---
  const groupNames = new Set(doc.groups.map((g) => g.name));
  for (const g of fragment.groups) {
    const copy = clone(g);
    copy.id = groupMap.get(g.id) as string;
    copy.name = uniqueName(g.name, groupNames);
    const parent = g.parentId ? (groupMap.get(g.parentId) ?? keepGroup(g.parentId)) : undefined;
    if (parent) copy.parentId = parent;
    else delete copy.parentId;
    doc.groups.push(copy);
    result.groupIds.push(copy.id);
  }

  // --- devices ---
  const deviceNames = new Set(doc.devices.map((d) => d.name));
  for (const src of fragment.devices) {
    const ports = portMaps.get(src.id) as Map<string, string>;
    const device: Device = clone(src);
    device.id = deviceMap.get(src.id) as string;
    device.name = uniqueName(src.name, deviceNames);
    device.ports = device.ports.map((p) => {
      const port = { ...p, id: ports.get(p.id) as string };
      if (p.parentPortId) {
        const parent = ports.get(p.parentPortId);
        if (parent) port.parentPortId = parent;
        else delete port.parentPortId;
      }
      if (p.vlan) {
        const vlan = { ...p.vlan };
        const untagged = network(vlan.untaggedNetworkId);
        if (untagged) vlan.untaggedNetworkId = untagged;
        else delete vlan.untaggedNetworkId;
        const tagged = (vlan.taggedNetworkIds ?? []).filter((id) => network(id));
        if (tagged.length > 0) vlan.taggedNetworkIds = tagged;
        else delete vlan.taggedNetworkIds;
        if (Object.keys(vlan).length > 0) port.vlan = vlan;
        else delete port.vlan;
      }
      return port;
    });
    device.portGroups = device.portGroups.map((g) => ({
      ...g,
      portIds: g.portIds.flatMap((pid) => {
        const mapped = ports.get(pid);
        return mapped ? [mapped] : [];
      }),
    }));
    delete device.hostname;
    delete device.serial;
    delete device.assetTag;
    const mgmtNetwork = network(src.mgmt?.networkId);
    if (mgmtNetwork) device.mgmt = { networkId: mgmtNetwork };
    else delete device.mgmt;

    // Containers.
    const host = src.hostId ? (deviceMap.get(src.hostId) ?? keepHost(src.hostId)) : undefined;
    if (host) device.hostId = host;
    else delete device.hostId;
    const group = src.groupId ? (groupMap.get(src.groupId) ?? keepGroup(src.groupId)) : undefined;
    if (group) device.groupId = group;
    else delete device.groupId;
    delete device.rack;
    if (src.rack) {
      const inFragment = groupMap.get(src.rack.groupId);
      const rackId = inFragment ?? keepGroup(src.rack.groupId);
      if (inFragment) device.rack = { ...src.rack, groupId: inFragment };
      else if (rackId) {
        // Same rack, next free slot (devices pasted earlier already occupy theirs).
        const { uHeight, face } = src.rack;
        device.rack = {
          groupId: rackId,
          uStart: freeRackSlot(doc, rackId, uHeight, undefined, face),
          uHeight,
          face,
        };
      }
    }
    doc.devices.push(device);
    result.deviceIds.push(device.id);
  }

  // --- view nodes ---
  for (const src of fragment.viewNodes) {
    const ref = nodeMap.get(src.ref);
    if (!ref) continue;
    const node: ViewNode = clone(src);
    node.ref = ref;
    delete node.parentRef;
    const parent = src.parentRef ? nodeMap.get(src.parentRef) : undefined;
    if (parent) {
      node.parentRef = parent;
    } else {
      const origin = keepParentRef(src.ref);
      if (origin) {
        node.parentRef = origin.parentRef;
        node.x = origin.x + dx;
        node.y = origin.y + dy;
      } else {
        node.x = snap(src.x + dx);
        node.y = snap(src.y + dy);
      }
      if (groupMap.has(src.ref)) result.rootGroupIds.push(ref);
      else result.rootDeviceIds.push(ref);
    }
    view.nodes.push(node);
  }
  // Devices without a view node (hand-made fragments) are placed on the root.
  const nodeRefs = new Set(fragment.viewNodes.map((n) => n.ref));
  for (const d of fragment.devices) {
    if (nodeRefs.has(d.id)) continue;
    const ref = deviceMap.get(d.id) as string;
    view.nodes.push({
      ref,
      x: snap((opts.at?.x ?? 0) + (opts.at ? 0 : dx)),
      y: snap((opts.at?.y ?? 0) + (opts.at ? 0 : dy)),
      display: "faceplate",
    });
    result.rootDeviceIds.push(ref);
  }

  // --- cables ---
  const portOf = (ref: { deviceId: string; portId: string }) => {
    const deviceId = deviceMap.get(ref.deviceId);
    const portId = portMaps.get(ref.deviceId)?.get(ref.portId);
    return deviceId && portId ? { deviceId, portId } : undefined;
  };
  for (const l of fragment.links) {
    const a = portOf(l.a);
    const b = portOf(l.b);
    if (!a || !b) {
      linkMap.delete(l.id);
      continue;
    }
    const link: Link = { ...clone(l), id: linkMap.get(l.id) as string, a, b };
    doc.links.push(link);
    result.linkIds.push(link.id);
  }

  // --- logical links ---
  for (const src of fragment.logicalLinks) {
    const endpoints = src.endpoints.flatMap((e) => {
      const deviceId = deviceMap.get(e.deviceId);
      if (!deviceId) return [];
      const ep = { ...e, deviceId };
      const portId = e.portId ? portMaps.get(e.deviceId)?.get(e.portId) : undefined;
      if (portId) ep.portId = portId;
      else delete ep.portId;
      return [ep];
    });
    if (endpoints.length < src.endpoints.length || endpoints.length < 2) {
      logicalMap.delete(src.id);
      continue;
    }
    const ll = clone(src);
    ll.id = logicalMap.get(src.id) as string;
    ll.endpoints = endpoints as LogicalLink["endpoints"];
    if (src.memberLinkIds) {
      const members = src.memberLinkIds.flatMap((id) => {
        const mapped = linkMap.get(id);
        return mapped ? [mapped] : [];
      });
      if (members.length > 0) ll.memberLinkIds = members;
      else delete ll.memberLinkIds;
    }
    const net = network(src.networkId);
    if (net) ll.networkId = net;
    else delete ll.networkId;
    doc.logicalLinks.push(ll);
    result.logicalLinkIds.push(ll.id);
  }

  // --- link presentation ---
  const edgeMap = new Map([...linkMap, ...logicalMap]);
  for (const e of fragment.viewEdges) {
    const ref = edgeMap.get(e.ref);
    if (!ref) continue;
    if (!view.edges) view.edges = [];
    view.edges.push({ ...clone(e), ref });
  }

  result.deviceIdMap = deviceMap;
  return result;
}

/** Document that holds just the fragment's parts; used to check an untrusted fragment. */
function syntheticDocument(f: Fragment): NetstackDocument {
  const doc = createDocument("clipboard");
  const first = doc.views[0] as View;
  doc.devices = f.devices;
  doc.links = f.links;
  doc.logicalLinks = f.logicalLinks;
  doc.groups = f.groups;
  doc.networks = f.networks;
  first.nodes = f.viewNodes;
  if (f.viewEdges.length > 0) first.edges = f.viewEdges;
  return doc;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Reads clipboard text as a fragment. Never trusts the input: JSON shape, then every part is
 * checked against the document JSON Schema, then a trial paste into an empty document must itself
 * be a schema-valid document. Returns null for anything else (ordinary text, other JSON, a
 * fragment of a newer major version, damaged data).
 */
export function parseFragment(text: string): Fragment | null {
  if (text.length < 20 || text.length > MAX_FRAGMENT_CHARS) return null;
  if (!text.trimStart().startsWith("{") || !text.includes(FRAGMENT_KIND)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw) || raw.kind !== FRAGMENT_KIND) return null;
  if (typeof raw.formatVersion !== "string" || !/^1\.\d+\.\d+$/.test(raw.formatVersion)) {
    return null;
  }
  if (typeof raw.sourceDocumentId !== "string") return null;
  const arrays = ["devices", "links", "logicalLinks", "groups", "viewNodes", "networks"] as const;
  for (const k of arrays) if (!Array.isArray(raw[k])) return null;
  const viewEdges = raw.viewEdges === undefined ? [] : raw.viewEdges;
  if (!Array.isArray(viewEdges)) return null;
  const origins = raw.origins === undefined ? {} : raw.origins;
  if (!isObject(origins)) return null;
  for (const o of Object.values(origins)) {
    if (
      !isObject(o) ||
      typeof o.parentRef !== "string" ||
      typeof o.x !== "number" ||
      typeof o.y !== "number"
    ) {
      return null;
    }
  }
  const fragment = { ...raw, viewEdges, origins } as unknown as Fragment;
  if (isEmptyFragment(fragment)) return null;

  if (!validateSchema(syntheticDocument(fragment)).ok) return null;
  // Trial paste: the result has to be a valid document too (fresh ids, no dangling references).
  const trial = createDocument("trial");
  trial.document.id = "00000000-0000-4000-8000-000000000000";
  let counter = 0;
  pasteFragment(trial, fragment, {
    newId: () => `00000000-0000-4000-9000-${String(++counter).padStart(12, "0")}`,
  });
  if (!validateSchema(trial).ok) return null;
  // Repeated ids in the fragment collapse onto one fresh id, and parent chains may loop: reject any
  // structural error (SEM001 duplicates, SEM002 dangling refs, SEM004 cycles...) the paste would cause.
  if (validateSemantics(trial).some((p) => p.severity === "error")) return null;
  return fragment;
}

export const serializeFragment = (fragment: Fragment): string => JSON.stringify(fragment);
