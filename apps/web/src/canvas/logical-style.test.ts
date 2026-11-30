import { describe, expect, it } from "vitest";
import { LOGICAL_KINDS, logicalStyle } from "./logical-style";

describe("logicalStyle", () => {
  it("colors the kinds", () => {
    expect(logicalStyle("vpn").color).toBe("#f472b6");
    expect(logicalStyle("lag").color).toBe("#a78bfa");
    expect(logicalStyle("stack").color).toBe(logicalStyle("lag").color);
    expect(logicalStyle("wireless").color).toBe("#60a5fa");
  });
  it("is always dashed; wireless is dotted (shorter dash)", () => {
    for (const k of LOGICAL_KINDS) expect(logicalStyle(k).dash).not.toBe("");
    const first = (k: string) => Number(logicalStyle(k).dash.split(" ")[0]);
    expect(first("wireless")).toBeLessThan(first("vpn"));
  });
  it("custom and x-* kinds are zinc", () => {
    expect(logicalStyle("custom")).toEqual(logicalStyle("x-whatever"));
    expect(logicalStyle("custom").color).toBe("#a1a1aa");
  });
  it("distinguishes kinds that need to differ", () => {
    const colors = new Set(
      ["vpn", "tunnel", "lag", "ha", "wireless", "routing", "vlan-trunk"].map(
        (k) => logicalStyle(k).color,
      ),
    );
    expect(colors.size).toBe(7);
  });
});
