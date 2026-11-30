import { instantiateTemplate, templatePortSets } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import { dropNodesFrom, planDrop } from "@/canvas/drop";
import { faceplateFor } from "@/canvas/faceplate";
import { findFreePosition } from "@/canvas/placement";
import { editorStore, type PendingPlacement } from "@/store";
import type { AddDeviceOptions } from "@/store/doc-ops";
import type { FlowNode } from "@/store/mapping";

export type PortCounts = Record<string, number>;
export type PlaceAt = PendingPlacement["at"];
type Point = { x: number; y: number };

export interface PlaceDeps {
  nodes: readonly FlowNode[];
  addDevice: (
    template: DeviceType,
    position: Point,
    opts: AddDeviceOptions | undefined,
    portCounts: PortCounts | undefined,
  ) => string;
  select: (selection: { deviceIds: string[]; linkIds: string[]; logicalLinkIds: string[] }) => void;
  /** Middle of the visible canvas in flow coordinates; only called for `{ kind: "center" }`. */
  viewportCenter: () => Point;
}

/** True when placing `template` should first ask for port counts. */
export const needsPrompt = (template: DeviceType): boolean =>
  (template.adjustablePorts ?? []).some((s) => s.prompt === true);

/** Faceplate size of `template` instantiated with `portCounts` (placement needs the real size). */
export function placementSize(
  template: DeviceType,
  portCounts: PortCounts | undefined,
  mode: "faceplate" | "compact" = "faceplate",
): { w: number; h: number } {
  const fp = faceplateFor(
    instantiateTemplate(template, portCounts ? { portCounts } : {}),
    mode,
    new Set(),
  );
  return { w: fp.width, h: fp.height };
}

/** Adds `template` with the given counts at `at` (a flow point, or the viewport center) and selects it. */
export function placeTemplate(
  template: DeviceType,
  portCounts: PortCounts | undefined,
  at: PlaceAt,
  deps: PlaceDeps,
): string {
  let position: Point;
  let opts: AddDeviceOptions | undefined;
  if (at.kind === "point") {
    const guest = template.category === "vm" || template.category === "container";
    const size = placementSize(template, portCounts, guest ? "compact" : "faceplate");
    const plan = planDrop(dropNodesFrom(deps.nodes), template.category, size, at);
    position = plan.position;
    opts = plan.opts;
  } else {
    const size = placementSize(template, portCounts);
    const occupied = deps.nodes
      .filter((n) => !n.parentId && n.type === "device")
      .map((n) => ({
        x: n.position.x,
        y: n.position.y,
        w: n.measured?.width ?? n.width ?? 160,
        h: n.measured?.height ?? n.height ?? 80,
      }));
    position = findFreePosition(occupied, deps.viewportCenter(), size);
  }
  const id = deps.addDevice(template, position, opts, portCounts);
  deps.select({ deviceIds: [id], linkIds: [], logicalLinkIds: [] });
  return id;
}

/** `placeTemplate` wired to the editor store. */
export function placeFromStore(
  template: DeviceType,
  portCounts: PortCounts | undefined,
  at: PlaceAt,
  viewportCenter: () => Point,
): string {
  const s = editorStore.getState();
  return placeTemplate(template, portCounts, at, {
    nodes: s.flow.nodes,
    addDevice: s.addDevice,
    select: s.select,
    viewportCenter,
  });
}

/** Entry point for drop / double-click / Enter: opens the count dialog or places right away. */
export function requestOrPlace(
  template: DeviceType,
  at: PlaceAt,
  viewportCenter: () => Point,
): void {
  if (needsPrompt(template)) {
    editorStore.getState().requestPlacement({ catalogId: template.catalogId, at });
    return;
  }
  placeFromStore(template, undefined, at, viewportCenter);
}

/** Ports of the template that no adjustable set controls. */
export function fixedPortCount(template: DeviceType): number {
  const adjustable = templatePortSets(template).reduce((n, s) => n + s.count * s.groups.length, 0);
  return template.ports.length - adjustable;
}

/** Total port count and the "24 RJ45 + 4 SFP+" breakdown for the chosen counts. */
export function summarizeCounts(
  template: DeviceType,
  counts: PortCounts,
): { total: number; breakdown: string } {
  const sets = templatePortSets(template);
  let total = fixedPortCount(template);
  const parts: string[] = [];
  for (const s of sets) {
    const n = counts[s.id] ?? s.count;
    total += n * s.groups.length;
    if (n > 0) parts.push(`${n} ${s.label.replace(/\s+ports?$/i, "")}`);
  }
  return { total, breakdown: parts.join(" + ") };
}
