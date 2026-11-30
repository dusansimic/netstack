import { dropNodesFrom, planGroupDrop } from "@/canvas/drop";
import { findFreePosition } from "@/canvas/placement";
import { editorStore, type Selection } from "@/store";
import type { AddGroupOptions } from "@/store/doc-ops";
import type { FlowNode } from "@/store/mapping";
import type { PaletteGroupKind } from "./palette";

type Point = { x: number; y: number };
export type GroupPlaceAt = { kind: "point"; x: number; y: number } | { kind: "center" };

/** Default canvas size of a new group (a rack is 42 U high; rooms and floors are smaller). */
export const GROUP_SIZES: Record<PaletteGroupKind, { w: number; h: number }> = {
  site: { w: 640, h: 440 },
  building: { w: 640, h: 440 },
  floor: { w: 480, h: 320 },
  room: { w: 480, h: 320 },
  rack: { w: 280, h: 600 },
  zone: { w: 400, h: 280 },
};

export interface PlaceGroupDeps {
  nodes: readonly FlowNode[];
  addGroup: (kind: PaletteGroupKind, position: Point, opts: AddGroupOptions) => string;
  select: (selection: Partial<Selection>) => void;
  /** Middle of the visible canvas in flow coordinates; only called for `{ kind: "center" }`. */
  viewportCenter: () => Point;
}

/**
 * Adds a group of `kind` and selects it. Dropped at a point it nests into the innermost group
 * under the pointer; at the viewport center it takes a free top-level spot.
 */
export function placeGroup(kind: PaletteGroupKind, at: GroupPlaceAt, deps: PlaceGroupDeps): string {
  const size = GROUP_SIZES[kind];
  let position: Point;
  let parentRef: string | undefined;
  if (at.kind === "point") {
    const plan = planGroupDrop(dropNodesFrom(deps.nodes), at);
    position = plan.position;
    parentRef = plan.parentRef;
  } else {
    const occupied = deps.nodes
      .filter((n) => !n.parentId)
      .map((n) => ({
        x: n.position.x,
        y: n.position.y,
        w: n.measured?.width ?? n.width ?? 160,
        h: n.measured?.height ?? n.height ?? 80,
      }));
    position = findFreePosition(occupied, deps.viewportCenter(), size);
  }
  const id = deps.addGroup(kind, position, {
    width: size.w,
    height: size.h,
    ...(parentRef ? { parentRef } : {}),
  });
  deps.select({ deviceIds: [], linkIds: [], logicalLinkIds: [], groupIds: [id] });
  return id;
}

/** `placeGroup` wired to the editor store. */
export function placeGroupFromStore(
  kind: PaletteGroupKind,
  at: GroupPlaceAt,
  viewportCenter: () => Point,
): string {
  const s = editorStore.getState();
  return placeGroup(kind, at, {
    nodes: s.flow.nodes,
    addGroup: s.addGroup,
    select: s.select,
    viewportCenter,
  });
}
