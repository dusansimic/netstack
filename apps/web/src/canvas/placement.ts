export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: Rect, b: Rect, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

export const snap = (v: number, grid = 8) => Math.round(v / grid) * grid;

/**
 * First free spot for a `w` x `h` node near `center` (its middle), scanning to the right and then
 * downwards in steps of one node. Falls back to the center when everything nearby is taken.
 */
export function findFreePosition(
  occupied: readonly Rect[],
  center: { x: number; y: number },
  size: { w: number; h: number },
  gap = 24,
): { x: number; y: number } {
  const startX = snap(center.x - size.w / 2);
  const startY = snap(center.y - size.h / 2);
  const stepX = size.w + gap;
  const stepY = size.h + gap;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 6; col++) {
      const candidate = { x: snap(startX + col * stepX), y: snap(startY + row * stepY) };
      const rect = { ...candidate, w: size.w, h: size.h };
      if (!occupied.some((o) => overlaps(rect, o, gap / 2))) return candidate;
    }
  }
  return { x: startX, y: startY };
}
