import { describe, expect, it } from "vitest";
import { layoutPortGroup } from "./index";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const origin = { col: 0, row: 0 };
const grid = (slots: ReturnType<typeof layoutPortGroup>) => slots.map((s) => [s.col, s.row]);

describe("layoutPortGroup", () => {
  it("returns nothing for an empty group", () => {
    expect(layoutPortGroup({ origin, rows: 2, portIds: [] })).toEqual([]);
  });

  it("defaults to column-major", () => {
    const a = layoutPortGroup({ origin, rows: 2, portIds: ids(4) });
    const b = layoutPortGroup({ origin, rows: 2, numbering: "column-major", portIds: ids(4) });
    expect(a).toEqual(b);
  });

  describe("column-major", () => {
    it("rows=1 is a single row", () => {
      const s = layoutPortGroup({ origin, rows: 1, numbering: "column-major", portIds: ids(3) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
      ]);
    });
    it("rows=2 puts odd ports on top, even below", () => {
      const s = layoutPortGroup({ origin, rows: 2, numbering: "column-major", portIds: ids(6) });
      expect(grid(s)).toEqual([
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1],
        [2, 0],
        [2, 1],
      ]);
      expect(s.filter((p) => p.row === 0).map((p) => p.portId)).toEqual(["p1", "p3", "p5"]);
    });
    it("rows=4 fills columns top to bottom", () => {
      const s = layoutPortGroup({ origin, rows: 4, numbering: "column-major", portIds: ids(8) });
      expect(grid(s)).toEqual([
        [0, 0],
        [0, 1],
        [0, 2],
        [0, 3],
        [1, 0],
        [1, 1],
        [1, 2],
        [1, 3],
      ]);
    });
    it("handles an uneven last column", () => {
      const s = layoutPortGroup({ origin, rows: 4, numbering: "column-major", portIds: ids(6) });
      expect(grid(s)).toEqual([
        [0, 0],
        [0, 1],
        [0, 2],
        [0, 3],
        [1, 0],
        [1, 1],
      ]);
    });
  });

  describe("row-major", () => {
    it("rows=1", () => {
      const s = layoutPortGroup({ origin, rows: 1, numbering: "row-major", portIds: ids(3) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
      ]);
    });
    it("rows=2 fills each row left to right", () => {
      const s = layoutPortGroup({ origin, rows: 2, numbering: "row-major", portIds: ids(6) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
        [0, 1],
        [1, 1],
        [2, 1],
      ]);
    });
    it("rows=4", () => {
      const s = layoutPortGroup({ origin, rows: 4, numbering: "row-major", portIds: ids(8) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
        [0, 2],
        [1, 2],
        [0, 3],
        [1, 3],
      ]);
    });
    it("handles an uneven last row", () => {
      const s = layoutPortGroup({ origin, rows: 2, numbering: "row-major", portIds: ids(5) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
        [0, 1],
        [1, 1],
      ]);
    });
  });

  describe("serpentine", () => {
    it("rows=1 equals row-major", () => {
      const s = layoutPortGroup({ origin, rows: 1, numbering: "serpentine", portIds: ids(3) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
      ]);
    });
    it("rows=2 reverses the second row", () => {
      const s = layoutPortGroup({ origin, rows: 2, numbering: "serpentine", portIds: ids(6) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
        [2, 1],
        [1, 1],
        [0, 1],
      ]);
    });
    it("rows=4 alternates direction", () => {
      const s = layoutPortGroup({ origin, rows: 4, numbering: "serpentine", portIds: ids(8) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 2],
        [1, 2],
        [1, 3],
        [0, 3],
      ]);
    });
    it("handles an uneven last row", () => {
      const s = layoutPortGroup({ origin, rows: 2, numbering: "serpentine", portIds: ids(5) });
      expect(grid(s)).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
        [2, 1],
        [1, 1],
      ]);
    });
  });

  describe("absolute coordinates", () => {
    it("adds the origin", () => {
      const s = layoutPortGroup({ origin: { col: 3, row: 2 }, rows: 2, portIds: ids(4) });
      expect(s.map((p) => [p.x, p.y])).toEqual([
        [3, 2],
        [3, 3],
        [4, 2],
        [4, 3],
      ]);
    });
    it("adds a half-slot gap after every gapEvery columns", () => {
      const s = layoutPortGroup({
        origin: { col: 1, row: 0 },
        rows: 2,
        gapEvery: 2,
        portIds: ids(12),
      });
      const xs = s.filter((p) => p.row === 0).map((p) => p.x);
      expect(xs).toEqual([1, 2, 3.5, 4.5, 6, 7]);
    });
    it("gapEvery=1 gaps between all columns", () => {
      const s = layoutPortGroup({ origin, rows: 1, gapEvery: 1, portIds: ids(3) });
      expect(s.map((p) => p.x)).toEqual([0, 1.5, 3]);
    });
    it("reports index and portId", () => {
      const s = layoutPortGroup({ origin, rows: 2, portIds: ["a", "b", "c"] });
      expect(s.map((p) => [p.index, p.portId])).toEqual([
        [0, "a"],
        [1, "b"],
        [2, "c"],
      ]);
    });
    it("a 24-port switch with gapEvery 6 spans 12 columns plus one half-slot gap", () => {
      const s = layoutPortGroup({
        origin,
        rows: 2,
        numbering: "column-major",
        gapEvery: 6,
        portIds: ids(24),
      });
      expect(Math.max(...s.map((p) => p.x))).toBe(11.5);
    });
  });
});
