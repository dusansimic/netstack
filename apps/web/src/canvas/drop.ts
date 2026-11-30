import type { DeviceCategory } from "@netstack/format";
import type { AddDeviceOptions } from "@/store/doc-ops";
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
    return n.type === "device"
      ? {
          id: n.id,
          type: "device" as const,
          category: n.data.device.category,
          x,
          y,
          w,
          h,
          faceplateH: n.data.faceplate.height,
        }
      : { id: n.id, type: "group" as const, x, y, w, h, faceplateH: GROUP_LABEL_H };
  });
}

const contains = (n: DropNode, p: { x: number; y: number }) =>
  p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h;
const smallest = (nodes: DropNode[]) => nodes.reduce((a, b) => (b.w * b.h < a.w * a.h ? b : a));

/**
 * Where and how a palette item dropped at `point` (flow coordinates) is placed.
 * - vm / container on a hypervisor or server: hosted by it (`hostId` + `parentRef`), shown compact
 *   below the host's faceplate; the host is grown to contain it.
 * - any device on a group: becomes its child (`parentRef` + `groupId`).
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
      opts: { parentRef: group.id, groupId: group.id },
    };
  }
  return free;
}
