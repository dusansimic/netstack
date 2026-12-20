import { readFileSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { layoutPortGroup, validateDeviceType } from "@netstack/format";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import netbox from "../../import/netbox.json";
import rules from "../../import/vendor-rules.json";
import { buildDraft, EXTENSION_KEY, sourceFromComments, writeDraft } from "./index";
import type { NetBoxDevice, VendorRules } from "./types";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/netbox/${name}`, import.meta.url), "utf8");
const crs326 = fixture("CRS326-24G-2S-Plus-IN.yaml");
const sg2210p = fixture("SG2210P.yaml");
const ucgUltra = fixture("UCG-Ultra.yaml");

const run = (yaml: string, path: string) =>
  buildDraft(parse(yaml) as NetBoxDevice, { path, commit: netbox.commit }, rules as VendorRules);

const crs = run(crs326, "device-types/MikroTik/CRS326-24G-2S-Plus-IN.yaml");
const sg = run(sg2210p, "device-types/TP-Link/SG2210P.yaml");
const ucg = run(ucgUltra, "device-types/Ubiquiti/UCG-Ultra.yaml");
const byName = (r: typeof crs, name: string) => r.draft.ports.find((p) => p.name === name);

describe("importer: CRS326-24G-2S+IN", () => {
  it("builds ids, names and provenance", () => {
    expect(crs.draft.catalogId).toBe("mikrotik/crs326-24g-2s-plus-in");
    expect(crs.draft.name).toBe("MikroTik CRS326-24G-2S+IN");
    expect(crs.draft.vendor).toBe("MikroTik");
    expect(crs.draft.version).toBe("1.0.0");
    expect(crs.draft.extensions?.[EXTENSION_KEY]).toEqual({
      netbox: { path: "device-types/MikroTik/CRS326-24G-2S-Plus-IN.yaml", commit: netbox.commit },
      checked: [],
    });
  });

  it("maps connectors, speeds, labels, console and PoE-in", () => {
    expect(crs.draft.ports).toHaveLength(27);
    expect(byName(crs, "ether2")).toMatchObject({
      connector: "rj45",
      medium: "copper",
      speedsMbps: [10, 100, 1000],
      label: "2",
    });
    expect(byName(crs, "sfp-sfpplus1")).toMatchObject({
      id: "sfp-sfpplus1",
      connector: "sfp+",
      medium: "fiber",
      speedsMbps: [1000, 10000],
      label: "SFP+ 1",
    });
    expect(byName(crs, "serial0")).toMatchObject({
      connector: "rj45-console",
      medium: "console",
      role: "console",
    });
    expect(byName(crs, "ether1")?.poe).toEqual({ role: "pd", standard: "passive-24v" });
    expect(byName(crs, "ether1")?.description).toBe("POE-IN");
  });

  it("applies the rule, rack form factor and the layout heuristic", () => {
    expect(crs.draft.category).toBe("switch-l3");
    expect(crs.draft.capabilities).toEqual({ managed: true, layer3: true });
    expect(crs.draft.tags).toEqual(["mikrotik", "routeros", "switch"]);
    expect(crs.draft.formFactor).toEqual({ rackUnits: 1, width: "19in" });
    const groups = crs.draft.portGroups;
    expect(groups.map((g) => [g.shape, g.portIds.length, g.rows])).toEqual([
      ["rj45", 24, 2],
      ["sfp", 2, 1],
      ["rj45", 1, 1],
    ]);
    const slots = layoutPortGroup(groups[0] as (typeof groups)[number]);
    expect(slots.slice(0, 3).map((s) => [s.portId, s.col, s.row])).toEqual([
      ["ether1", 0, 0],
      ["ether2", 0, 1],
      ["ether3", 1, 0],
    ]);
    expect(groups.map((g) => g.origin.col)).toEqual([0, 13, 16]);
  });

  it("takes the source from comments, starts unchecked and lists items to check", () => {
    expect(crs.draft.source).toBe("https://mikrotik.com/product/crs326_24g_2s_in");
    expect(crs.warnings).toEqual([]);
    expect(crs.toCheck.some((t) => t.startsWith("layout"))).toBe(true);
    expect(crs.toCheck.some((t) => t.startsWith("poe"))).toBe(true);
  });

  it("is schema-valid once the source is set", () => {
    const result = validateDeviceType(crs.draft);
    expect(result.ok ? [] : result.errors).toEqual([]);
  });
});

describe("importer: SG2210P", () => {
  it("maps PoE+ pse ports and SFP; unrack device is desktop; Omada rule", () => {
    expect(sg.draft.catalogId).toBe("tp-link/sg2210p");
    expect(sg.draft.category).toBe("switch-l2");
    expect(sg.draft.tags).toEqual(["tp-link", "omada", "switch"]);
    expect(sg.draft.formFactor).toEqual({ width: "desktop" });
    expect(byName(sg, "Ethernet 1")?.poe).toEqual({ role: "pse", standard: "802.3at" });
    expect(byName(sg, "Ethernet 9")).toMatchObject({ connector: "sfp", speedsMbps: [1000] });
    expect(sg.draft.source).toMatch(/^https:\/\/www\.tp-link\.com\//);
    expect(sg.draft.partNumber).toBe("SG2210P v5.20");
  });

  it("uses one row for an 8-port desktop run and notes the missing PoE budget", () => {
    expect(sg.draft.portGroups.map((g) => [g.rows, g.portIds.length])).toEqual([
      [1, 8],
      [1, 2],
    ]);
    expect(sg.toCheck.find((t) => t.startsWith("poe"))).toContain("poeBudgetW");
  });
});

describe("importer: UCG-Ultra", () => {
  it("gives WAN its own group, uses the gateway rule and the model slug without vendor prefix", () => {
    expect(ucg.draft.catalogId).toBe("ubiquiti/unifi-cloud-gateway-ultra");
    expect(ucg.draft.category).toBe("gateway");
    expect(ucg.draft.capabilities).toEqual({ managed: true, layer3: true, controller: true });
    expect(ucg.draft.tags).toEqual(["ubiquiti", "unifi", "gateway"]);
    expect(byName(ucg, "Port 5")).toMatchObject({ role: "wan", speedsMbps: [100, 1000, 2500] });
    expect(ucg.draft.portGroups.map((g) => [g.label, g.portIds.length])).toEqual([
      ["RJ45", 4],
      ["WAN", 1],
    ]);
    expect(ucg.draft.source).toBe(
      "https://techspecs.ui.com/unifi/cloud-gateways/ucg-ultra?subcategory=all-cloud-gateways",
    );
  });
});

describe("importer: --slug", () => {
  it("overrides the model slug in the catalog id only", () => {
    const r = buildDraft(
      parse(ucgUltra) as NetBoxDevice,
      { path: "device-types/Ubiquiti/UCG-Ultra.yaml", commit: netbox.commit },
      rules as VendorRules,
      { slug: "ucg-ultra" },
    );
    expect(r.draft.catalogId).toBe("ubiquiti/ucg-ultra");
    expect(r.draft.name).toBe(ucg.draft.name);
  });
});

describe("importer: edge cases", () => {
  const base = { manufacturer: "MikroTik", model: "Foo", slug: "mikrotik-foo" };

  it("collapses Wi-Fi interfaces into one wireless port", () => {
    const r = buildDraft(
      {
        ...base,
        model: "cAP ax",
        interfaces: [
          { name: "ether1", type: "1000base-t" },
          { name: "wlan1", type: "ieee802.11ax" },
          { name: "wlan2", type: "ieee802.11ax" },
        ],
      },
      { path: "x", commit: "c" },
      rules as VendorRules,
    );
    const wifi = r.draft.ports.filter((p) => p.connector === "wireless");
    expect(wifi).toHaveLength(1);
    expect(r.draft.capabilities?.wireless).toBe(true);
    expect(r.draft.category).toBe("access-point");
    expect(r.draft.portGroups.at(-1)?.shape).toBe("round");
  });

  it("skips virtual types, maps mgmt_only and warns on unknown types", () => {
    const r = buildDraft(
      {
        ...base,
        model: "CRS1",
        interfaces: [
          { name: "bridge", type: "bridge" },
          { name: "mgmt", type: "1000base-t", mgmt_only: true },
          { name: "weird", type: "400gbase-x-qsfpdd" },
        ],
      },
      { path: "x", commit: "c" },
      rules as VendorRules,
    );
    expect(r.draft.ports.map((p) => p.name)).toEqual(["mgmt", "weird"]);
    expect(r.draft.ports[0]?.role).toBe("mgmt");
    expect(r.draft.ports[1]?.connector).toBe("x-400gbase-x-qsfpdd");
    expect(r.warnings.some((w) => w.includes("skipped interface"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("unknown type"))).toBe(true);
  });

  it("maps all PoE types and warns on unknown ones", () => {
    const types = [
      "type1-ieee802.3af",
      "type2-ieee802.3at",
      "type3-ieee802.3bt",
      "type4-ieee802.3bt",
      "passive-48v-4pair",
      "magic",
    ];
    const r = buildDraft(
      {
        ...base,
        interfaces: types.map((t, i) => ({
          name: `e${i}`,
          type: "1000base-t",
          poe_mode: "pse",
          poe_type: t,
        })),
      },
      { path: "x", commit: "c" },
      rules as VendorRules,
    );
    expect(r.draft.ports.map((p) => p.poe?.standard)).toEqual([
      "802.3af",
      "802.3at",
      "802.3bt-type3",
      "802.3bt-type4",
      "passive-48v",
      "x-magic",
    ]);
    expect(r.warnings.filter((w) => w.includes("poe_type"))).toHaveLength(1);
  });

  it("falls back to category generic with a warning when no rule matches", () => {
    const r = buildDraft(
      { manufacturer: "MikroTik", model: "Zzz", interfaces: [{ name: "e1", type: "1000base-t" }] },
      { path: "x", commit: "c" },
      rules as VendorRules,
    );
    expect(r.draft.category).toBe("generic");
    expect(r.draft.tags).toEqual([]);
    expect(r.warnings.some((w) => w.includes("no vendor rule"))).toBe(true);
    expect(r.draft.catalogId).toBe("mikrotik/zzz");
  });

  it("omits the source when comments hold no vendor URL", () => {
    expect(sourceFromComments("see https://example.com/x", ["mikrotik.com"])).toBeUndefined();
    expect(sourceFromComments("[p](https://www.mikrotik.com/a).", ["mikrotik.com"])).toBe(
      "https://www.mikrotik.com/a",
    );
    expect(sourceFromComments("http://mikrotik.com/a", ["mikrotik.com"])).toBeUndefined();
    const r = buildDraft(
      { ...base, interfaces: [{ name: "e1", type: "1000base-t" }], comments: "nothing" },
      { path: "x", commit: "c" },
      rules as VendorRules,
    );
    expect(r.draft.source).toBeUndefined();
    expect(r.warnings.some((w) => w.includes("source"))).toBe(true);
  });
});

describe("writeDraft", () => {
  it("refuses to overwrite without force", async () => {
    const dir = await mkdtemp(join(tmpdir(), "netstack-import-"));
    const file = await writeDraft(dir, crs.draft);
    expect(file.endsWith("mikrotik/crs326-24g-2s-plus-in.json")).toBe(true);
    await expect(writeDraft(dir, crs.draft)).rejects.toThrow(/--force/);
    await writeFile(file, "changed");
    await writeDraft(dir, crs.draft, { force: true });
    expect(JSON.parse(await readFile(file, "utf8")).catalogId).toBe(crs.draft.catalogId);
  });
});
