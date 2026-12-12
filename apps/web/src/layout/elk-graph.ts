import type { DeviceCategory, NetstackDocument } from "@netstack/format";
import type { ElkExtendedEdge, ElkNode, ElkPort } from "elkjs/lib/elk-api";
import { faceplateFor } from "@/canvas/faceplate";
import { getView, indexDocument } from "@/store/mapping";

/**
 * Pure document <-> ELK mapping for "Arrange". Only *types* of elkjs are imported here; the
 * engine itself is loaded lazily by `elk-client.ts` (worker) or by the tests (bundled).
 */

export const GRID = 8;
export const DEFAULT_SIZE = { w: 160, h: 80 };
export const ROOT_ID = "root";

/** Measured (or known) node sizes by ref, in px. */
export type ElkSizes = Readonly<Record<string, { w: number; h: number }>>;

export const ELK_LAYOUT_OPTIONS: Readonly<Record<string, string>> = {
  "elk.algorithm": "layered",
  "elk.direction": "DOWN",
  "elk.layered.spacing.nodeNodeBetweenLayers": "80",
  "elk.spacing.nodeNode": "40",
  "elk.spacing.componentComponent": "60",
  "elk.separateConnectedComponents": "true",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.padding": "[top=0,left=0,bottom=0,right=0]",
};

/** Upper layers first: core / edge devices are placed above the access layer and endpoints. */
const TIER: Partial<Record<DeviceCategory, number>> = {
  internet: 0,
  "cloud-service": 0,
  modem: 1,
  ont: 1,
  gateway: 1,
  firewall: 1,
  router: 1,
  "switch-l3": 2,
  "wireless-controller": 2,
  "switch-l2": 3,
  "patch-panel": 3,
  "media-converter": 3,
  "poe-injector": 3,
  "access-point": 4,
  hypervisor: 4,
  server: 4,
  nas: 4,
};
const DEFAULT_TIER = 5;
const tierOf = (c: DeviceCategory): number => TIER[c] ?? DEFAULT_TIER;

const snap = (v: number) => Math.round(v / GRID) * GRID;

/** Root-level view nodes (no drawn parent) and the root ancestor lookup. */
function viewStructure(doc: NetstackDocument) {
  const view = getView(doc);
  const index = indexDocument(doc);
  const present = new Map(
    view.nodes
      .filter((n) => index.devices.has(n.ref) || index.groups.has(n.ref))
      .map((n) => [n.ref, n]),
  );
  const parentOf = (ref: string): string | undefined => {
    const p = present.get(ref)?.parentRef;
    return p && present.has(p) ? p : undefined;
  };
  const roots = [...present.values()].filter((n) => !parentOf(n.ref));
  const rootByRef = new Map(roots.map((n) => [n.ref, n]));
  /** The root-level ancestor of `ref` (itself when it is a root); undefined when not in the view. */
  const rootOf = (ref: string): string | undefined => {
    if (!present.has(ref)) return undefined;
    let cur = ref;
    const seen = new Set([cur]);
    for (let p = parentOf(cur); p && !seen.has(p); p = parentOf(cur)) {
      seen.add(p);
      cur = p;
    }
    return cur;
  };
  return { index, roots, rootByRef, rootOf };
}

/** Number of root-level view nodes (what "Arrange" moves). */
export function rootNodeRefs(doc: NetstackDocument): string[] {
  return viewStructure(doc).roots.map((n) => n.ref);
}

export const elkPortId = (nodeRef: string, portId: string) => `${nodeRef}/${portId}`;

/**
 * ELK input for the root-level nodes: devices and groups are atomic boxes of their measured size,
 * physical links become edges between root ancestors (parallel pairs once, self-loops dropped).
 * Root devices that are an endpoint themselves get fixed ports at the faceplate positions of the
 * connectors, so the layout orders cables like the handles are ordered.
 */
export function buildElkGraph(doc: NetstackDocument, sizes: ElkSizes = {}): ElkNode {
  const { index, roots, rootByRef, rootOf } = viewStructure(doc);

  const sizeOf = (ref: string) => {
    const vn = rootByRef.get(ref);
    const known = sizes[ref];
    if (known) return known;
    const device = index.devices.get(ref);
    if (device && vn?.width === undefined && vn?.height === undefined) {
      const plate = faceplateFor(
        device,
        vn?.display ?? "faceplate",
        new Set(Object.keys(index.linked.get(ref) ?? {})),
      );
      return { w: plate.width, h: plate.height };
    }
    return { w: vn?.width ?? DEFAULT_SIZE.w, h: vn?.height ?? DEFAULT_SIZE.h };
  };

  const ports = new Map<string, ElkPort[]>();
  const addPort = (ref: string, portId: string, w: number, h: number): string | undefined => {
    const device = index.devices.get(ref);
    const vn = rootByRef.get(ref);
    if (!device || !vn) return undefined;
    const plate = faceplateFor(
      device,
      vn.display ?? "faceplate",
      new Set(Object.keys(index.linked.get(ref) ?? {})),
    );
    const placement = plate.ports.find((p) => p.portId === portId);
    if (!placement) return undefined;
    const id = elkPortId(ref, portId);
    const list = ports.get(ref) ?? [];
    if (!list.some((p) => p.id === id)) {
      list.push({
        id,
        x: Math.max(0, Math.min(w, placement.cx)),
        y: placement.side === "top" ? 0 : h,
        width: 0,
        height: 0,
        layoutOptions: { "elk.port.side": placement.side === "top" ? "NORTH" : "SOUTH" },
      });
      ports.set(ref, list);
    }
    return id;
  };

  const edges: ElkExtendedEdge[] = [];
  const seenPairs = new Set<string>();
  for (const link of doc.links) {
    const da = index.devices.get(link.a.deviceId);
    const db = index.devices.get(link.b.deviceId);
    if (!da || !db) continue;
    // Upper-tier device is the source, so layers read top (core) to bottom (edge).
    const [from, to] =
      tierOf(db.category) < tierOf(da.category) ? [link.b, link.a] : [link.a, link.b];
    const rf = rootOf(from.deviceId);
    const rt = rootOf(to.deviceId);
    if (!rf || !rt || rf === rt) continue;
    const key = rf < rt ? `${rf}\u0000${rt}` : `${rt}\u0000${rf}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    const source =
      (rf === from.deviceId && addPort(rf, from.portId, sizeOf(rf).w, sizeOf(rf).h)) || rf;
    const target = (rt === to.deviceId && addPort(rt, to.portId, sizeOf(rt).w, sizeOf(rt).h)) || rt;
    edges.push({ id: link.id, sources: [source], targets: [target] });
  }

  const children: ElkNode[] = roots.map((n) => {
    const { w, h } = sizeOf(n.ref);
    const nodePorts = ports.get(n.ref);
    return {
      id: n.ref,
      width: w,
      height: h,
      ...(nodePorts
        ? { ports: nodePorts, layoutOptions: { "elk.portConstraints": "FIXED_POS" } }
        : {}),
    };
  });
  return { id: ROOT_ID, layoutOptions: { ...ELK_LAYOUT_OPTIONS }, children, edges };
}

/**
 * New view positions for the root-level nodes from an ELK result: snapped to the 8 px grid and
 * shifted so the top-left corner of the arranged nodes stays where the old one was.
 */
export function applyElkLayout(
  doc: NetstackDocument,
  result: Pick<ElkNode, "children">,
): Record<string, { x: number; y: number }> {
  const { roots } = viewStructure(doc);
  const old = new Map(roots.map((n) => [n.ref, n]));
  const laid = (result.children ?? []).filter(
    (c) => old.has(c.id) && c.x !== undefined && c.y !== undefined,
  );
  if (laid.length === 0) return {};
  const minX = Math.min(...laid.map((c) => c.x ?? 0));
  const minY = Math.min(...laid.map((c) => c.y ?? 0));
  const oldMinX = Math.min(...laid.map((c) => old.get(c.id)?.x ?? 0));
  const oldMinY = Math.min(...laid.map((c) => old.get(c.id)?.y ?? 0));
  const dx = snap(oldMinX) - minX;
  const dy = snap(oldMinY) - minY;
  const out: Record<string, { x: number; y: number }> = {};
  for (const c of laid) out[c.id] = { x: snap((c.x ?? 0) + dx), y: snap((c.y ?? 0) + dy) };
  return out;
}

/** Minimal ELK surface used by `runArrange` (implemented by elkjs, worker or bundled). */
export interface ElkLike {
  layout: (graph: ElkNode) => Promise<ElkNode>;
}

/** Lays out the root nodes of `doc`; resolves to the new positions by ref. */
export async function computeArrange(
  doc: NetstackDocument,
  sizes: ElkSizes,
  elk: ElkLike,
): Promise<Record<string, { x: number; y: number }>> {
  const graph = buildElkGraph(doc, sizes);
  if ((graph.children?.length ?? 0) < 2) return {};
  return applyElkLayout(doc, await elk.layout(graph));
}
