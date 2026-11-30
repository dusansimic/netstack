import { genericTemplates, getTemplate } from "@netstack/catalog";
import { describe, expect, it } from "vitest";
import { needsPrompt, placementSize, summarizeCounts } from "./place";

const sw = getTemplate("generic/switch");

describe("needsPrompt", () => {
  it("is true for presets with a prompting set", () => {
    expect(sw && needsPrompt(sw)).toBe(true);
  });
  it("is false for presets without adjustable sets", () => {
    const fixed = genericTemplates.find((t) => !t.adjustablePorts?.length);
    expect(fixed).toBeDefined();
    expect(fixed && needsPrompt(fixed)).toBe(false);
  });
  it("is false when no set prompts", () => {
    const pc = getTemplate("generic/pc");
    expect(pc && needsPrompt(pc)).toBe(false);
  });
});

describe("placementSize", () => {
  it("grows with the port count", () => {
    if (!sw) throw new Error("missing generic/switch");
    const small = placementSize(sw, { rj45: 8, sfp: 0 });
    const big = placementSize(sw, { rj45: 48, sfp: 4 });
    expect(big.w).toBeGreaterThan(small.w);
  });
});

describe("summarizeCounts", () => {
  it("totals chosen counts", () => {
    if (!sw) throw new Error("missing generic/switch");
    expect(summarizeCounts(sw, { rj45: 24, sfp: 4 })).toEqual({
      total: 28,
      breakdown: "24 RJ45 + 4 SFP+",
    });
  });
});
