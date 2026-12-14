import { existsSync } from "node:fs";
import {
  createDocument,
  type DeviceType,
  layoutPortGroup,
  validateDeviceType,
  validateSchema,
  validateSemantics,
} from "@netstack/format";
import { describe, expect, it } from "vitest";
import netbox from "../import/netbox.json";
import rules from "../import/vendor-rules.json";
import { brandedTemplates } from "./generated/branded";
import { CHECK_ITEMS, EXTENSION_KEY } from "./import";
import {
  genericTemplates,
  getTemplate,
  instantiateTemplate,
  isBrandedCatalogId,
  registerTemplates,
  vendorGroups,
  vendorSlug,
} from "./index";

interface Provenance {
  netbox?: { path: string; commit: string };
  checked?: string[];
  notes?: string;
}

const crs = brandedTemplates.find(
  (t) => t.catalogId === "mikrotik/crs326-24g-2s-plus-in",
) as DeviceType;

describe("branded templates", () => {
  it("includes the two reference entries and unique ids", () => {
    const ids = brandedTemplates.map((t) => t.catalogId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining(["mikrotik/crs326-24g-2s-plus-in", "tp-link/tl-sg108e"]),
    );
    expect([...ids].sort()).toEqual(ids);
  });

  describe.each(brandedTemplates.map((t) => [t.catalogId, t] as const))("%s", (id, t) => {
    const prov = t.extensions?.[EXTENSION_KEY] as Provenance | undefined;

    it("is a schema-valid DeviceType", () => {
      const result = validateDeviceType(t);
      expect(result.ok ? [] : result.errors).toEqual([]);
    });

    it("catalogId equals the file path and the folder is the vendor slug", () => {
      expect(id).toBe(`${vendorSlug(t.vendor as string)}/${id.split("/")[1]}`);
      expect(existsSync(new URL(`../devices/${id}.json`, import.meta.url))).toBe(true);
      expect(isBrandedCatalogId(id)).toBe(true);
      expect(t.vendor).toBeTruthy();
    });

    it("cites an https source on a vendor domain", () => {
      const url = new URL(t.source as string);
      expect(url.protocol).toBe("https:");
      const domains = (rules.vendors as Record<string, { domains: string[] }>)[t.vendor as string]
        ?.domains;
      expect(domains?.some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`))).toBe(true);
    });

    it("has fixed ports and a vendor tag", () => {
      expect(t.adjustablePorts).toBeUndefined();
      expect(t.tags).toContain(t.vendor?.toLowerCase());
      expect(t.capabilities).toBeDefined();
      expect(t.formFactor).toBeDefined();
    });

    it("has unique port ids and names; each port in exactly one group", () => {
      const ids = t.ports.map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
      const names = t.ports.map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
      expect(t.portGroups.flatMap((g) => g.portIds).sort()).toEqual([...ids].sort());
    });

    it("has a PoE budget when ports supply power", () => {
      // Some vendors give only a current limit, not a watt budget. The entry then says so explicitly.
      const unpublished =
        (t.extensions?.["xyz.d4s4.netstack"] as { poeBudgetUnpublished?: boolean } | undefined)
          ?.poeBudgetUnpublished === true;
      if (t.ports.some((p) => p.poe?.role === "pse") && !unpublished) {
        expect(t.capabilities?.poeBudgetW).toBeGreaterThan(0);
      }
    });

    it("does not collide with a generic id", () => {
      expect(genericTemplates.some((g) => g.catalogId === id)).toBe(false);
    });

    it("has every check item and a pinned NetBox commit", () => {
      expect([...(prov?.checked ?? [])].sort()).toEqual([...CHECK_ITEMS].sort());
      if (prov?.netbox) expect(prov.netbox.commit).toBe(netbox.commit);
      expect(prov?.notes).toBeTruthy();
    });

    it("instantiates into a clean document", () => {
      const doc = createDocument("t");
      const device = instantiateTemplate(t);
      doc.devices.push(device);
      doc.views[0]?.nodes.push({ ref: device.id, x: 0, y: 0 });
      expect(validateSchema(doc).ok).toBe(true);
      expect(validateSemantics(doc).filter((p) => p.severity !== "info")).toEqual([]);
      const seen = new Set<string>();
      for (const g of device.portGroups) {
        for (const slot of layoutPortGroup(g)) {
          const key = `${g.face}:${slot.x}:${slot.y}`;
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      }
    });
  });
});

describe("CRS326-24G-2S+IN acceptance", () => {
  const nameOf = (id: string) => crs.ports.find((p) => p.id === id)?.name;

  it("has 24 RJ45, 2 SFP+ and 1 serial console with RouterOS names", () => {
    expect(crs.ports.filter((p) => p.connector === "rj45").map((p) => p.name)).toEqual(
      Array.from({ length: 24 }, (_, i) => `ether${i + 1}`),
    );
    expect(crs.ports.filter((p) => p.connector === "sfp+").map((p) => p.name)).toEqual([
      "sfp-sfpplus1",
      "sfp-sfpplus2",
    ]);
    expect(crs.ports.filter((p) => p.connector === "rj45-console")).toHaveLength(1);
    expect(crs.ports).toHaveLength(27);
    expect(crs.adjustablePorts).toBeUndefined();
  });

  it("lays out two RJ45 rows in column pairs, ether1 and ether2 sharing a column", () => {
    const group = crs.portGroups.find((g) => g.shape === "rj45" && g.portIds.length === 24);
    expect(group?.rows).toBe(2);
    const slots = layoutPortGroup(group as NonNullable<typeof group>);
    const at = (name: string) => {
      const s = slots.find((x) => nameOf(x.portId) === name);
      return [s?.col, s?.row];
    };
    // Datasheet photo: ether1 (PoE IN) is the bottom-left port, ether2 directly above it.
    expect(at("ether1")).toEqual([0, 1]);
    expect(at("ether2")).toEqual([0, 0]);
    expect(at("ether3")).toEqual([1, 1]);
    expect(at("ether24")).toEqual([11, 0]);
    expect(group?.gapEvery).toBe(4);
  });

  it("puts the console left of the RJ45 block and the SFP+ ports right of it", () => {
    const pos = (shapeIds: string[]) =>
      crs.portGroups.find((g) => g.portIds.includes(shapeIds[0] as string))?.origin.col as number;
    expect(pos(["serial0"])).toBeLessThan(pos(["ether1"]));
    expect(pos(["ether1"])).toBeLessThan(pos(["sfp-sfpplus1"]));
  });
});

describe("registry", () => {
  it("registers branded templates for lookup and vendor groups", () => {
    expect(getTemplate("mikrotik/crs326-24g-2s-plus-in")).toBeUndefined();
    registerTemplates(brandedTemplates);
    registerTemplates(brandedTemplates);
    expect(getTemplate("tp-link/tl-sg108e")?.model).toBe("TL-SG108E");
    expect(vendorGroups().map((g) => [g.id, g.label])).toEqual([
      ["mikrotik", "MikroTik"],
      ["tp-link", "TP-Link"],
      ["ubiquiti", "Ubiquiti"],
    ]);
  });

  it("throws on a generic id collision", () => {
    const generic = genericTemplates[0] as DeviceType;
    expect(() => registerTemplates([structuredClone(generic)])).toThrow(/generic/);
    expect(() => registerTemplates([{ ...crs, catalogId: "generic/evil" }])).toThrow(/generic/);
  });
});
