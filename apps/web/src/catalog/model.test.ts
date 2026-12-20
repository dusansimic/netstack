import { genericTemplates } from "@netstack/catalog";
import { brandedTemplates } from "@netstack/catalog/branded";
import type { DeviceType } from "@netstack/format";
import { describe, expect, it } from "vitest";
import {
  categoryGroups,
  entryDownload,
  filterEntries,
  filtersToParams,
  formFactorLabel,
  hasPoe,
  hasSfp,
  NO_FILTERS,
  netboxProvenance,
  parseFilters,
  poeLabel,
  portPoeLabel,
  portSummary,
  safeSourceUrl,
  vendorOf,
  vendorsOf,
} from "./model";

const all: DeviceType[] = [...genericTemplates, ...brandedTemplates];
const crs = brandedTemplates.find((t) => t.catalogId === "mikrotik/crs326-24g-2s-plus-in");
if (!crs) throw new Error("CRS326 fixture missing");

describe("summaries", () => {
  it("summarises connectors in faceplate order", () => {
    expect(portSummary(crs)).toBe("24× RJ45 · 2× SFP+ · 1× Console");
  });

  it("handles no ports and custom connectors", () => {
    expect(portSummary({ ports: [] })).toBe("No ports");
    expect(
      portSummary({
        ports: [{ id: "a", name: "a", connector: "x-foo" }],
      }),
    ).toBe("1× FOO");
  });

  it("detects SFP and PoE", () => {
    expect(hasSfp(crs)).toBe(true);
    expect(hasPoe(crs)).toBe(false);
    const poe = genericTemplates.find((t) => t.catalogId === "generic/switch-poe");
    expect(poe && hasPoe(poe)).toBe(true);
  });

  it("labels PoE budget, form factor and vendor", () => {
    expect(poeLabel({ ports: [], capabilities: { poeBudgetW: 120 } })).toBe("120 W");
    expect(poeLabel({ ports: [] })).toBe("");
    expect(formFactorLabel({ formFactor: { rackUnits: 1, width: "19in" } })).toBe('1U 19"');
    expect(formFactorLabel({ formFactor: { width: "desktop" } })).toBe("desktop");
    expect(vendorOf(crs)).toBe("MikroTik");
    expect(vendorOf(genericTemplates[0] as DeviceType)).toBe("Generic");
    expect(portPoeLabel({ poe: { role: "pse", standard: "802.3at", budgetW: 30 } })).toBe(
      "PSE 802.3at 30 W",
    );
    expect(portPoeLabel({})).toBe("");
  });
});

describe("filtering", () => {
  it("returns everything without filters, branded before generic", () => {
    const rows = filterEntries(all, NO_FILTERS);
    expect(rows).toHaveLength(all.length);
    expect(vendorOf(rows[0] as DeviceType)).not.toBe("Generic");
    expect(vendorOf(rows.at(-1) as DeviceType)).toBe("Generic");
  });

  it("matches text against vendor, model and part number", () => {
    const ids = (text: string) =>
      filterEntries(all, { ...NO_FILTERS, text }).map((t) => t.catalogId);
    expect(ids("crs326")).toContain(crs.catalogId);
    expect(ids("mikrotik crs326")).toEqual([crs.catalogId]);
    expect(ids("CRS326-24G-2S+IN")).toContain(crs.catalogId);
    expect(ids("no-such-device")).toEqual([]);
  });

  it("combines vendor, SFP, port range and category group", () => {
    const rows = filterEntries(all, { ...NO_FILTERS, vendors: ["MikroTik"], sfp: true });
    expect(rows.map((t) => t.catalogId)).toContain(crs.catalogId);
    expect(rows.every((t) => t.vendor === "MikroTik" && hasSfp(t))).toBe(true);
    const range = filterEntries(all, { ...NO_FILTERS, minPorts: 27, maxPorts: 27 });
    expect(range.every((t) => t.ports.length === 27)).toBe(true);
    expect(range.map((t) => t.catalogId)).toContain(crs.catalogId);
    const switching = filterEntries(all, { ...NO_FILTERS, group: "switching" });
    expect(switching.every((t) => t.category.startsWith("switch"))).toBe(true);
    expect(filterEntries(all, { ...NO_FILTERS, poe: true }).every(hasPoe)).toBe(true);
  });

  it("lists vendors with Generic last and category groups in palette order", () => {
    const vendors = vendorsOf(all);
    expect(vendors.at(-1)).toBe("Generic");
    expect(vendors).toContain("MikroTik");
    expect(categoryGroups(all).map((g) => g.id)).toContain("switching");
  });
});

describe("search params", () => {
  it("round-trips filters", () => {
    const f = {
      text: "crs",
      vendors: ["MikroTik", "TP-Link"],
      group: "switching",
      minPorts: 8,
      maxPorts: 48,
      poe: true,
      sfp: true,
    };
    const params = filtersToParams(f);
    expect(parseFilters(new URLSearchParams(params.toString()))).toEqual(f);
  });

  it("omits defaults, keeps unrelated params and ignores bad numbers", () => {
    expect(filtersToParams(NO_FILTERS).toString()).toBe("");
    const out = filtersToParams(
      { ...NO_FILTERS, text: "x" },
      new URLSearchParams("id=a%2Fb&poe=1"),
    );
    expect(out.get("id")).toBe("a/b");
    expect(out.has("poe")).toBe(false);
    const parsed = parseFilters(new URLSearchParams("min=abc&max=-3&poe=0"));
    expect(parsed.minPorts).toBeUndefined();
    expect(parsed.maxPorts).toBeUndefined();
    expect(parsed.poe).toBe(false);
  });
});

describe("provenance and download", () => {
  it("reads the NetBox origin", () => {
    expect(netboxProvenance(crs)?.path).toContain("CRS326");
    expect(netboxProvenance({})).toBeUndefined();
    expect(
      netboxProvenance({ extensions: { "xyz.d4s4.netstack": { netbox: 1 } } }),
    ).toBeUndefined();
  });

  it("links only http(s) sources", () => {
    expect(safeSourceUrl({ source: "https://mikrotik.com/x" })).toBe("https://mikrotik.com/x");
    expect(safeSourceUrl({ source: "javascript:alert(1)" })).toBeUndefined();
    expect(safeSourceUrl({})).toBeUndefined();
  });

  it("builds a download", () => {
    const d = entryDownload(crs);
    expect(d.filename).toBe("mikrotik-crs326-24g-2s-plus-in.device-type.json");
    expect(JSON.parse(d.text).catalogId).toBe(crs.catalogId);
  });
});
