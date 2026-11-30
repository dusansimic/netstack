import type { DeviceCategory } from "@netstack/format";
import type { AddDeviceOptions, NodeSizes } from "@/store/doc-ops";
import type { FlowNode } from "@/store/mapping";
import { snap } from "./placement";

/** Categories that can run guests (vm / container) when a guest is dropped on them. */
export const HOST_CATEGORIES: readonly DeviceCategory[] = ["hypervisor", "server"];
export const GUEST_CATEGORIES: readonly DeviceCategory[] = ["vm", "container"];

/** Room kept between a host's faceplate / edge and its guests, and below a group's label. */
export const GUEST_PAD = 12;
const GROUP_LABEL_H = 28;

export interface DropNode {
  id: string;
  type: "device" | "group";
  category?: DeviceCategory;
  /** Absolute rectangle in flow coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Height of the device's own faceplate (guests live below it). */
  faceplateH: number;
  /** Position relative to the parent (equals x / y without one). */
  rx: number;
  ry: number;
  parentId?: string;
  /** Host of a hosted device. */
  hostId?: string;
  /** Kind of a group node (a rack takes rack placements instead of `groupId`). */
  kind?: string;
}

export interface DropPlan {
  /** Position in the coordinate space of the parent (absolute when there is none). */
  position: { x: number; y: number };
  opts: AddDeviceOptions;
}

/** Absolute rectangles of the flow nodes (parent offsets summed). */
export function dropNodesFrom(nodes: readonly FlowNode[]): DropNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const abs = (n: FlowNode): { x: number; y: number } => {
    let x = n.position.x;
    let y = n.position.y;
    const seen = new Set([n.id]);
    for (let p = n.parentId ? byId.get(n.parentId) : undefined; p && !seen.has(p.id); ) {
      seen.add(p.id);
      x += p.position.x;
      y += p.position.y;
      p = p.parentId ? byId.get(p.parentId) : undefined;
    }
    return { x, y };
  };
  return nodes.map((n) => {
    const { x, y } = abs(n);
    const w = n.measured?.width ?? n.width ?? n.initialWidth ?? 160;
    const h = n.measured?.height ?? n.height ?? n.initialHeight ?? 80;
    const common = {
      id: n.id,
      x,
      y,
      w,
      h,
      rx: n.position.x,
      ry: n.position.y,
      ...(n.parentId ? { parentId: n.parentId } : {}),
    };
    return n.type === "device"
      ? {
          ...common,
          type: "device" as const,
          category: n.data.device.category,
          faceplateH: n.data.faceplate.height,
          ...(n.data.device.hostId ? { hostId: n.data.device.hostId } : {}),
        }
      : {
          ...common,
          type: "group" as const,
          faceplateH: GROUP_LABEL_H,
          kind: n.data.group.kind,
        };
  });
}

/** Sizes of the nodes for the doc ops that grow hosts / place guests. */
export function sizesFrom(nodes: readonly DropNode[]): NodeSizes {
  return Object.fromEntries(
    nodes.map((n) => [n.id, { w: n.w, h: n.h, faceplateH: n.faceplateH }] as const),
  );
}

const contains = (n: DropNode, p: { x: number; y: number }) =>
  p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h;
const smallest = (nodes: DropNode[]) => nodes.reduce((a, b) => (b.w * b.h < a.w * a.h ? b : a));

/**
 * Where and how a palette item dropped at `point` (flow coordinates) is placed.
 * - vm / container on a hypervisor or server: hosted by it (`hostId` + `parentRef`), shown compact
 *   below the host's faceplate; the host is grown to contain it.
 * - any device on a group: becomes its child (`parentRef` + `groupId`; on a rack: a rack placement).
 * - otherwise: free placement. The innermost (smallest) matching container wins.
 */
export function planDrop(
  nodes: readonly DropNode[],
  category: DeviceCategory,
  size: { w: number; h: number },
  point: { x: number; y: number },
): DropPlan {
  const free: DropPlan = { position: { x: snap(point.x), y: snap(point.y) }, opts: {} };

  if (GUEST_CATEGORIES.includes(category)) {
    const hosts = nodes.filter(
      (n) =>
        n.type === "device" &&
        n.category &&
        HOST_CATEGORIES.includes(n.category) &&
        contains(n, point),
    );
    if (hosts.length > 0) {
      const host = smallest(hosts);
      const x = Math.max(GUEST_PAD, snap(point.x - host.x));
      const y = Math.max(host.faceplateH + GUEST_PAD, snap(point.y - host.y));
      return {
        position: { x, y },
        opts: {
          display: "compact",
          parentRef: host.id,
          hostId: host.id,
          resizeParent: {
            ref: host.id,
            width: Math.max(host.w, x + size.w + GUEST_PAD),
            height: Math.max(host.h, y + size.h + GUEST_PAD),
          },
        },
      };
    }
  }

  const groups = nodes.filter((n) => n.type === "group" && contains(n, point));
  if (groups.length > 0) {
    const group = smallest(groups);
    return {
      position: {
        x: Math.max(0, snap(point.x - group.x)),
        y: Math.max(GROUP_LABEL_H, snap(point.y - group.y)),
      },
      opts:
        group.kind === "rack"
          ? { parentRef: group.id, rackGroupId: group.id }
          : { parentRef: group.id, groupId: group.id },
    };
  }
  return free;
}

export interface GroupDropPlan {
  /** Position in the coordinate space of the parent group (absolute when there is none). */
  position: { x: number; y: number };
  /** The innermost group under the pointer: the new group nests inside it. */
  parentRef?: string;
}

/** Where a group dropped at `point` goes: inside the innermost group under it, or free. */
export function planGroupDrop(
  nodes: readonly DropNode[],
  point: { x: number; y: number },
): GroupDropPlan {
  const groups = nodes.filter((n) => n.type === "group" && contains(n, point));
  if (groups.length === 0) return { position: { x: snap(point.x), y: snap(point.y) } };
  const parent = smallest(groups);
  return {
    position: {
      x: Math.max(0, snap(point.x - parent.x)),
      y: Math.max(GROUP_LABEL_H, snap(point.y - parent.y)),
    },
    parentRef: parent.id,
  };
}

/** Ids of `rootId` and everything below it (by parentId). */
function subtreeIds(nodes: readonly DropNode[], rootId: string): Set<string> {
  const out = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) {
      if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
        out.add(n.id);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * The innermost container (smallest) under the center of the dragged node, or null for the top
 * level. Devices go into groups, and into hosts when they are guests (vm / container) or already
 * hosted; groups go into groups. The node itself and everything below it are never containers.
 */
export function findDropContainer(nodes: readonly DropNode[], draggedId: string): string | null {
  const dragged = nodes.find((n) => n.id === draggedId);
  if (!dragged) return null;
  const center = { x: dragged.x + dragged.w / 2, y: dragged.y + dragged.h / 2 };
  const excluded = subtreeIds(nodes, draggedId);
  const guest =
    dragged.type === "device" &&
    (dragged.hostId !== undefined ||
      (dragged.category !== undefined && GUEST_CATEGORIES.includes(dragged.category)));
  const candidates = nodes.filter((n) => {
    if (excluded.has(n.id) || !contains(n, center)) return false;
    if (n.type === "group") return true;
    return guest && n.category !== undefined && HOST_CATEGORIES.includes(n.category);
  });
  return candidates.length === 0 ? null : smallest(candidates).id;
}

export interface DragMove {
  id: string;
  /** Position relative to the current parent (what is written when the parent stays). */
  x: number;
  y: number;
  /** Absolute position (what a reparent keeps). */
  ax: number;
  ay: number;
  /** The new container when it differs from the current parent (null: top level); else undefined. */
  parent?: string | null;
  /** Set when the move takes a hosted device out of its host. */
  leavesHost?: string;
}

/** What dropping the dragged nodes means: their positions and, where it changes, their container. */
export function planDragEnd(nodes: readonly DropNode[], draggedIds: readonly string[]): DragMove[] {
  const dragged = new Set(draggedIds);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const hasDraggedAncestor = (n: DropNode) => {
    const seen = new Set<string>();
    for (let p = n.parentId; p && !seen.has(p); p = byId.get(p)?.parentId) {
      if (dragged.has(p)) return true;
      seen.add(p);
    }
    return false;
  };
  const moves: DragMove[] = [];
  for (const id of draggedIds) {
    const n = byId.get(id);
    if (!n || hasDraggedAncestor(n)) continue;
    const move: DragMove = { id, x: n.rx, y: n.ry, ax: n.x, ay: n.y };
    const container = findDropContainer(nodes, id);
    if (container !== (n.parentId ?? null)) {
      move.parent = container;
      if (n.hostId !== undefined && container !== n.hostId) move.leavesHost = n.hostId;
    }
    moves.push(move);
  }
  return moves;
}
