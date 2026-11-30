import { describe, expect, it } from "vitest";
import { computeExportGeometry, shouldIncludeNode, slugify } from "./export";

describe("slugify", () => {
  it("lowercases, strips diacritics and dashes", () => {
    expect(slugify("Moja Mreža Čćž!")).toBe("moja-mreza-ccz");
    expect(slugify("  Home  Lab / v2 ")).toBe("home-lab-v2");
  });
  it("falls back", () => {
    expect(slugify("")).toBe("netstack");
    expect(slugify("日本語")).toBe("netstack");
    expect(slugify("---")).toBe("netstack");
  });
});

describe("computeExportGeometry", () => {
  it("uses zoom 1 plus padding for small diagrams", () => {
    const g = computeExportGeometry({ x: 100, y: 50, width: 400, height: 200 }, 40);
    expect(g.width).toBe(480);
    expect(g.height).toBe(280);
    expect(g.viewport).toEqual({ x: -60, y: -10, zoom: 1 });
    expect(g.pixelRatio).toBe(2);
  });
  it("clamps large diagrams", () => {
    const g = computeExportGeometry({ x: 0, y: 0, width: 40000, height: 10000 }, 0, 8192);
    expect(g.width).toBe(8192);
    expect(g.height).toBe(2048);
    expect(g.viewport.zoom).toBeCloseTo(8192 / 40000);
    expect(g.pixelRatio).toBe(1);
  });
  it("drops pixel ratio when doubling would exceed the clamp", () => {
    const g = computeExportGeometry({ x: 0, y: 0, width: 5000, height: 100 }, 0, 8192);
    expect(g.width).toBe(5000);
    expect(g.pixelRatio).toBe(1);
  });
  it("handles empty bounds", () => {
    const g = computeExportGeometry({ x: 0, y: 0, width: 0, height: 0 }, 0);
    expect(g.width).toBe(1);
  });
});

describe("shouldIncludeNode", () => {
  it("filters overlay elements", () => {
    const mk = (c: string) => ({ classList: { contains: (x: string) => x === c } });
    expect(shouldIncludeNode(mk("react-flow__minimap"))).toBe(false);
    expect(shouldIncludeNode(mk("ns-logical-handle"))).toBe(false);
    expect(shouldIncludeNode(mk("react-flow__node"))).toBe(true);
    expect(shouldIncludeNode({})).toBe(true);
  });
});
