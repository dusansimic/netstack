import type { PortGroup } from "./generated/types";

export interface PortSlot {
  portId: string;
  /** Position of the port in `portIds`. */
  index: number;
  /** Grid column inside the group (0-based). */
  col: number;
  /** Grid row inside the group (0-based). */
  row: number;
  /** Absolute x on the device face, in slot units (includes origin and gaps). */
  x: number;
  /** Absolute y on the device face, in slot units (includes origin). */
  y: number;
}

export type PortGroupLayoutInput = Pick<
  PortGroup,
  "origin" | "rows" | "numbering" | "gapEvery" | "portIds"
>;

/**
 * Pure grid layout of a port group; generic over any id list (data ports now, power ports later).
 *
 * - column-major (default): fill each column top to bottom, then the next column.
 * - row-major: fill each row left to right, then the next row.
 * - serpentine: row-major, but every second row runs right to left.
 *
 * `x = origin.col + col + (gapEvery ? floor(col / gapEvery) * 0.5 : 0)`, `y = origin.row + row`.
 */
export function layoutPortGroup(group: PortGroupLayoutInput): PortSlot[] {
  const { origin, gapEvery, portIds } = group;
  const rows = Math.max(1, Math.floor(group.rows));
  const numbering = group.numbering ?? "column-major";
  const columns = Math.ceil(portIds.length / rows);

  return portIds.map((portId, index) => {
    let col: number;
    let row: number;
    if (numbering === "column-major") {
      col = Math.floor(index / rows);
      row = index % rows;
    } else {
      row = Math.floor(index / columns);
      const c = index % columns;
      col = numbering === "serpentine" && row % 2 === 1 ? columns - 1 - c : c;
    }
    const gap = gapEvery ? Math.floor(col / gapEvery) * 0.5 : 0;
    return { portId, index, col, row, x: origin.col + col + gap, y: origin.row + row };
  });
}
