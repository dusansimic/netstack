import {
  type Device,
  layoutPortGroup,
  type Port,
  type PortGroup,
  type ViewNodeDisplay,
} from "@netstack/format";

/** Pure geometry of a device node (header + faceplate), in CSS pixels relative to the node's top-left. */
export const SLOT = 18;
export const PAD = 8;
export const HEADER_H = 30;
export const MIN_NODE_WIDTH = 132;
const BAND_GAP = 6;
const BAND_LABEL_H = 12;

export type PortShape = "rj45" | "sfp" | "qsfp" | "round" | "generic";
export type HandleSide = "top" | "bottom";

export interface PortPlacement {
  portId: string;
  groupId: string;
  /** Center of the connector. */
  cx: number;
  cy: number;
  /** Connector size. */
  w: number;
  h: number;
  shape: PortShape;
  side: HandleSide;
}

export interface FaceBand {
  face: string;
  top: number;
  height: number;
}

export interface Faceplate {
  width: number;
  height: number;
  ports: PortPlacement[];
  /** Face bands; labels are only drawn when there is more than one. */
  bands: FaceBand[];
}

const SIZES: Record<PortShape, [number, number]> = {
  rj45: [14, 14],
  sfp: [16, 11],
  qsfp: [17, 12],
  round: [12, 12],
  generic: [12, 12],
};

export function shapeOf(port: Port, group?: PortGroup): PortShape {
  if (group?.shape) return group.shape;
  const c = port.connector;
  if (c === "rj45" || c === "rj45-console") return "rj45";
  if (c.startsWith("qsfp")) return "qsfp";
  if (c.startsWith("sfp")) return "sfp";
  if (c === "wireless" || c === "virtual") return "round";
  return "generic";
}

const FACE_ORDER = ["front", "rear", "left", "right", "top", "bottom"];

function finish(
  ports: PortPlacement[],
  bands: FaceBand[],
  rightmost: number,
  bottom: number,
): Faceplate {
  return {
    width: Math.max(MIN_NODE_WIDTH, Math.ceil(rightmost + PAD)),
    height: Math.ceil(bottom),
    ports,
    bands,
  };
}

/**
 * Faceplate geometry for a device.
 *
 * - `faceplate`: every port group laid out with `layoutPortGroup` (slot units -> px). Groups are
 *   stacked per face (front, rear, ...).
 * - `compact` / `icon`: only ports in `linkedPortIds`, in one row in device port order.
 *
 * Ports in the top row of a group attach on top, all others on the bottom.
 */
export function layoutFaceplate(
  device: Pick<Device, "ports" | "portGroups">,
  display: ViewNodeDisplay,
  linkedPortIds: ReadonlySet<string>,
): Faceplate {
  const portById = new Map(device.ports.map((p) => [p.id, p]));
  const ports: PortPlacement[] = [];
  const bands: FaceBand[] = [];

  if (display !== "faceplate") {
    const groupOf = new Map<string, PortGroup>();
    for (const g of device.portGroups) for (const id of g.portIds) groupOf.set(id, g);
    const linked = device.ports.filter((p) => linkedPortIds.has(p.id));
    linked.forEach((port, i) => {
      const group = groupOf.get(port.id);
      const shape = shapeOf(port, group);
      const [w, h] = SIZES[shape];
      ports.push({
        portId: port.id,
        groupId: group?.id ?? "",
        cx: PAD + i * SLOT + SLOT / 2,
        cy: HEADER_H + PAD + SLOT / 2,
        w,
        h,
        shape,
        side: "top",
      });
    });
    if (linked.length === 0) return finish(ports, bands, 0, HEADER_H + PAD);
    bands.push({ face: "front", top: HEADER_H, height: SLOT + 2 * PAD });
    return finish(ports, bands, PAD + linked.length * SLOT, HEADER_H + SLOT + 2 * PAD);
  }

  const faces = [...new Set(device.portGroups.map((g) => g.face))].sort(
    (a, b) => FACE_ORDER.indexOf(a) - FACE_ORDER.indexOf(b),
  );
  let top = HEADER_H;
  let rightmost = 0;
  for (const face of faces) {
    const groups = device.portGroups.filter((g) => g.face === face);
    const labelH = faces.length > 1 ? BAND_LABEL_H : 0;
    let maxRow = -1;
    for (const group of groups) {
      for (const slot of layoutPortGroup(group)) {
        const port = portById.get(slot.portId);
        if (!port) continue;
        const shape = shapeOf(port, group);
        const [w, h] = SIZES[shape];
        const cx = PAD + slot.x * SLOT + SLOT / 2;
        const cy = top + labelH + PAD + slot.y * SLOT + SLOT / 2;
        ports.push({
          portId: port.id,
          groupId: group.id,
          cx,
          cy,
          w,
          h,
          shape,
          side: slot.row === 0 ? "top" : "bottom",
        });
        rightmost = Math.max(rightmost, cx + SLOT / 2);
        maxRow = Math.max(maxRow, slot.y);
      }
    }
    if (maxRow < 0) continue;
    const height = labelH + (maxRow + 1) * SLOT + 2 * PAD;
    bands.push({ face, top, height });
    top += height + BAND_GAP;
  }
  if (bands.length === 0) return finish(ports, bands, 0, HEADER_H + PAD);
  return finish(ports, bands, rightmost, top - BAND_GAP);
}

/** Cache so unchanged devices keep the same Faceplate object (cheap equality in node reuse). */
const cache = new WeakMap<object, Map<string, Faceplate>>();

export function faceplateFor(
  device: Device,
  display: ViewNodeDisplay,
  linkedPortIds: ReadonlySet<string>,
): Faceplate {
  const detailed = display === "faceplate";
  const key = detailed ? "full" : `c:${[...linkedPortIds].sort().join(",")}`;
  let perDevice = cache.get(device);
  if (!perDevice) {
    perDevice = new Map();
    cache.set(device, perDevice);
  }
  let plate = perDevice.get(key);
  if (!plate) {
    plate = layoutFaceplate(device, display, linkedPortIds);
    perDevice.set(key, plate);
  }
  return plate;
}
