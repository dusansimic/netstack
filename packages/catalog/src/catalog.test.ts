import {
  createDocument,
  type DeviceType,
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
  nextName,
} from "./index";

describe("generic templates", () => {
  it("lists the planned presets", () => {
    const ids = genericTemplates.map((t) => t.catalogId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        "generic/switch-8-rj45",
        "generic/switch-24-rj45-4-sfp",
        "generic/router-5-rj45",
        "generic/internet",
        "generic/vm",
        "generic/container",
        "generic/generic-box",
        "generic/patch-panel-24",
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
      const doc = createDocument("t");
      const device = instantiateTemplate(template);
      doc.devices.push(device);
      doc.views[0].nodes.push({ ref: device.id, x: 0, y: 0 });
      expect(validateSchema(doc).ok).toBe(true);
      expect(validateSemantics(doc).filter((p) => p.severity !== "info")).toEqual([]);
    });
  });

  it("groups templates by palette category", () => {
    const flat = genericTemplateGroups.flatMap((g) => g.templates);
    expect(flat).toHaveLength(genericTemplates.length);
    expect(genericTemplateGroups.map((g) => g.id)).toEqual(
      expect.arrayContaining(["edge", "routing", "switching", "wireless", "compute"]),
    );
    const switching = genericTemplateGroups.find((g) => g.id === "switching");
    expect(switching?.templates.every((t) => t.category.startsWith("switch"))).toBe(true);
  });

  it("looks templates up by id", () => {
    expect(getTemplate("generic/pc")?.category).toBe("pc");
    expect(getTemplate("nope")).toBeUndefined();
  });
});

describe("instantiateTemplate", () => {
  const sw = getTemplate("generic/switch-24-rj45-4-sfp") as DeviceType;

  it("assigns fresh ids to device, ports and groups and remaps portIds", () => {
    const a = instantiateTemplate(sw);
    const b = instantiateTemplate(sw);
    const all = [a, b].flatMap((d) => [
      d.id,
      ...d.ports.map((p) => p.id),
      ...d.portGroups.map((g) => g.id),
    ]);
    expect(new Set(all).size).toBe(all.length);
    for (const d of [a, b]) {
      const portIds = new Set(d.ports.map((p) => p.id));
      for (const g of d.portGroups) for (const id of g.portIds) expect(portIds.has(id)).toBe(true);
      expect(d.ports.map((p) => p.name)).toEqual(sw.ports.map((p) => p.name));
      expect(d.catalogRef).toEqual({ catalogId: sw.catalogId, version: sw.version });
    }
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
