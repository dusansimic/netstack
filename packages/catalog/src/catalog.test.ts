import {
  createDocument,
  type DeviceType,
  layoutPortGroup,
  validateDeviceType,
  validateSchema,
  validateSemantics,
} from "@netstack/format";
import { describe, expect, it } from "vitest";
import {
  genericTemplateGroups,
  genericTemplates,
  getTemplate,
  instantiateTemplate,
  LEGACY_ALIASES,
  nextName,
  resolveCatalogId,
} from "./index";

describe("generic templates", () => {
  it("lists the planned presets", () => {
    const ids = genericTemplates.map((t) => t.catalogId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        "generic/switch",
        "generic/switch-poe",
        "generic/switch-l3",
        "generic/router",
        "generic/gateway",
        "generic/gateway-wifi",
        "generic/gateway-rack",
        "generic/internet",
        "generic/vm",
        "generic/container",
        "generic/generic-box",
        "generic/patch-panel",
        "generic/poe-injector",
      ]),
    );
  });

  describe.each(genericTemplates.map((t) => [t.catalogId, t] as const))("%s", (_id, template) => {
    it("is a schema-valid DeviceType", () => {
      const result = validateDeviceType(template);
      expect(result.ok ? [] : result.errors).toEqual([]);
    });

    it("has unique port ids and every port in exactly one group", () => {
      const ids = template.ports.map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
      const grouped = template.portGroups.flatMap((g) => g.portIds);
      expect([...grouped].sort()).toEqual([...ids].sort());
    });

    it("instantiates into a semantically valid document", () => {
      expectValidInstance(template, {});
    });

    describe("adjustable port sets", () => {
      const sets = template.adjustablePorts ?? [];
      const groupIds = sets.flatMap((s) => s.groups.map((g) => g.groupId));

      it("references existing groups, each in at most one set; set ids are unique", () => {
        const known = new Set(template.portGroups.map((g) => g.id));
        for (const id of groupIds) expect(known.has(id)).toBe(true);
        expect(new Set(groupIds).size).toBe(groupIds.length);
        expect(new Set(sets.map((s) => s.id)).size).toBe(sets.length);
      });

      for (const set of sets) {
        it(`set "${set.id}" has a consistent default and layout`, () => {
          expect(set.max).toBeGreaterThanOrEqual(set.min);
          const counts = set.groups.map(
            (g) => template.portGroups.find((x) => x.id === g.groupId)?.portIds.length ?? -1,
          );
          expect(new Set(counts).size).toBe(1);
          const count = counts[0] ?? -1;
          expect(count).toBeGreaterThanOrEqual(set.min);
          expect(count).toBeLessThanOrEqual(set.max);
          if (set.layout) {
            expect(set.layout.some((b) => b.minCount <= set.min)).toBe(true);
            const pick = set.layout
              .filter((b) => b.minCount <= count)
              .sort((a, b) => b.minCount - a.minCount)[0];
            for (const g of set.groups) {
              const tg = template.portGroups.find((x) => x.id === g.groupId);
              expect(tg?.rows).toBe(pick?.rows);
              expect(tg?.gapEvery).toBe(pick?.gapEvery);
            }
          }
        });

        it(`set "${set.id}" template ports equal prototype + naming at the default count`, () => {
          for (const g of set.groups) {
            const tg = template.portGroups.find((x) => x.id === g.groupId);
            const actual = (tg?.portIds ?? []).map((id) => {
              const { id: _id, ...rest } = template.ports.find(
                (p) => p.id === id,
              ) as DeviceType["ports"][number];
              return rest;
            });
            const expected = actual.map((_, i) => ({
              ...structuredClone(g.port),
              name: `${g.naming.prefix}${g.naming.start + i}`,
            }));
            expect(actual).toEqual(expected);
          }
        });

        it(`set "${set.id}" instantiates validly at min, default and max`, () => {
          const def = template.portGroups.find((x) => x.id === set.groups[0]?.groupId)?.portIds
            .length as number;
          for (const count of [set.min, def, set.max]) {
            expectValidInstance(template, { [set.id]: count });
          }
        });
      }
    });
  });

  it("groups templates by palette category", () => {
    const flat = genericTemplateGroups.flatMap((g) => g.templates);
    expect(flat).toHaveLength(genericTemplates.length);
    expect(genericTemplateGroups.map((g) => g.id)).toEqual(
      expect.arrayContaining(["edge", "routing", "switching", "wireless", "compute", "power"]),
    );
    const switching = genericTemplateGroups.find((g) => g.id === "switching");
    expect(switching?.templates.every((t) => t.category.startsWith("switch"))).toBe(true);
  });

  it("looks templates up by id", () => {
    expect(getTemplate("generic/pc")?.category).toBe("pc");
    expect(getTemplate("nope")).toBeUndefined();
  });
});

function expectValidInstance(template: DeviceType, portCounts: Record<string, number>) {
  const doc = createDocument("t");
  const device = instantiateTemplate(template, { portCounts });
  doc.devices.push(device);
  doc.views[0].nodes.push({ ref: device.id, x: 0, y: 0 });
  expect(validateSchema(doc).ok).toBe(true);
  expect(validateSemantics(doc).filter((p) => p.severity !== "info")).toEqual([]);
  const ids = device.ports.map((p) => p.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(device.portGroups.flatMap((g) => g.portIds).sort()).toEqual([...ids].sort());
  const names = device.ports.map((p) => p.name);
  expect(new Set(names).size).toBe(names.length);
  const seen = new Set<string>();
  for (const g of device.portGroups) {
    for (const slot of layoutPortGroup(g)) {
      const key = `${g.face}:${slot.x}:${slot.y}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  }
}

describe("instantiateTemplate", () => {
  const sw = getTemplate("generic/switch") as DeviceType;

  it("assigns fresh ids to device, ports and groups and remaps portIds", () => {
    const a = instantiateTemplate(sw);
    const b = instantiateTemplate(sw);
    const all = [a, b].flatMap((d) => [d.id, ...d.ports.map((p) => p.id)]);
    expect(new Set(all).size).toBe(all.length);
    for (const d of [a, b]) {
      const portIds = new Set(d.ports.map((p) => p.id));
      for (const g of d.portGroups) for (const id of g.portIds) expect(portIds.has(id)).toBe(true);
      expect(d.ports.map((p) => p.name)).toEqual(sw.ports.map((p) => p.name));
      expect(d.catalogRef).toEqual({ catalogId: sw.catalogId, version: sw.version });
    }
  });

  it("keeps template group ids", () => {
    const d = instantiateTemplate(sw);
    expect(d.portGroups.map((g) => g.id)).toEqual(sw.portGroups.map((g) => g.id));
  });

  it("applies portCounts, clamped, with layout reflow", () => {
    const d = instantiateTemplate(sw, { portCounts: { rj45: 24, sfp: 4 } });
    expect(d.ports).toHaveLength(28);
    expect(d.portGroups.map((g) => [g.rows, g.gapEvery, g.origin.col])).toEqual([
      [2, 6, 0],
      [2, undefined, 14],
    ]);
    expect(instantiateTemplate(sw, { portCounts: { rj45: 999, sfp: -3 } }).ports).toHaveLength(48);
    const empty = instantiateTemplate(sw);
    expect(empty.portGroups[1]?.portIds).toEqual([]);
  });

  it("does not mutate or alias the template", () => {
    const before = JSON.stringify(sw);
    const d = instantiateTemplate(sw);
    const first = d.ports[0];
    if (first) first.name = "changed";
    expect(JSON.stringify(sw)).toBe(before);
  });

  it("names devices base-counter, skipping names in use", () => {
    expect(instantiateTemplate(sw).name).toBe("switch-1");
    expect(instantiateTemplate(sw, { existingNames: ["switch-1", "switch-2"] }).name).toBe(
      "switch-3",
    );
    expect(nextName("ap", [])).toBe("ap-1");
    expect(instantiateTemplate(getTemplate("generic/access-point") as DeviceType).name).toBe(
      "ap-1",
    );
    expect(instantiateTemplate(sw, { name: "core" }).name).toBe("core");
  });

  it("marks vm and container as virtual", () => {
    expect(instantiateTemplate(getTemplate("generic/vm") as DeviceType).virtual).toBe(true);
    expect(instantiateTemplate(sw).virtual).toBeUndefined();
  });
});

describe("legacy aliases", () => {
  const nums = (n: number, prefix = "") => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
  // Port names of the pre-merge preset files, in order.
  const OLD_NAMES: Record<string, string[]> = {
    "generic/switch-5-rj45": nums(5),
    "generic/switch-8-rj45": nums(8),
    "generic/switch-16-rj45": nums(16),
    "generic/switch-24-rj45-4-sfp": [...nums(24), ...nums(4, "SFP+")],
    "generic/switch-48-rj45-4-sfp": [...nums(48), ...nums(4, "SFP+")],
    "generic/switch-8-rj45-2-sfp-poe": [...nums(8), ...nums(2, "SFP+")],
    "generic/switch-l3-24-rj45-4-sfp": [...nums(24), ...nums(4, "SFP+")],
    "generic/router-5-rj45": ["WAN", ...nums(4, "LAN")],
    "generic/patch-panel-24": [...nums(24), ...nums(24, "R")],
  };

  it("covers every alias", () => {
    expect(Object.keys(LEGACY_ALIASES).sort()).toEqual(Object.keys(OLD_NAMES).sort());
  });

  it.each(Object.entries(OLD_NAMES))("%s reproduces the old port names", (id, names) => {
    expect(getTemplate(id)).toBeUndefined();
    const resolved = resolveCatalogId(id);
    expect(resolved?.portCounts).toBeDefined();
    const d = instantiateTemplate(resolved?.template as DeviceType, {
      portCounts: resolved?.portCounts,
    });
    expect(d.ports.map((p) => p.name)).toEqual(names);
  });

  it("resolves current ids without counts and unknown ids to undefined", () => {
    expect(resolveCatalogId("generic/switch")?.portCounts).toBeUndefined();
    expect(resolveCatalogId("generic/switch")?.template.catalogId).toBe("generic/switch");
    expect(resolveCatalogId("generic/nope")).toBeUndefined();
  });

  it("an empty port group raises no semantic problems", () => {
    const sw = getTemplate("generic/switch-l3") as DeviceType;
    const d = instantiateTemplate(sw, { portCounts: { sfp: 0 } });
    expect(d.portGroups.find((g) => g.id === "g-sfp")?.portIds).toEqual([]);
    const doc = createDocument("t");
    doc.devices.push(d);
    doc.views[0].nodes.push({ ref: d.id, x: 0, y: 0 });
    expect(validateSemantics(doc).filter((p) => p.severity !== "info")).toEqual([]);
  });
});
