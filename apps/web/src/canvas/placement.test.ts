import { describe, expect, it } from "vitest";
import { findFreePosition, snap } from "./placement";

describe("findFreePosition", () => {
  const size = { w: 100, h: 50 };
  it("centers on an empty canvas, snapped to the grid", () => {
    expect(findFreePosition([], { x: 200, y: 100 }, size)).toEqual({ x: 152, y: 72 });
  });
  it("moves right of an occupied spot", () => {
    const first = findFreePosition([], { x: 200, y: 100 }, size);
    const second = findFreePosition([{ ...first, ...size }], { x: 200, y: 100 }, size);
    expect(second.x).toBeGreaterThanOrEqual(first.x + size.w);
    expect(second.y).toBe(first.y);
  });
  it("wraps to the next row when the row is full", () => {
    const occupied = Array.from({ length: 6 }, (_, i) => ({
      x: snap(150 + i * 124),
      y: 80,
      ...size,
    }));
    const p = findFreePosition(occupied, { x: 200, y: 100 }, size);
    expect(p.y).toBeGreaterThan(72);
  });
});
