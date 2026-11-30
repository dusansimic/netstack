import deviceTypeSchema from "@netstack/format/schema/device-type.schema.json";
import netstackSchema from "@netstack/format/schema/netstack.schema.json";
import { describe, expect, it } from "vitest";
import { buildDocsModel, hasRaw, typeOf } from "./model";

const small = {
  title: "Root",
  description: "root desc",
  type: "object",
  required: ["a"],
  properties: {
    a: { description: "A", $ref: "#/$defs/Thing" },
    list: { type: "array", items: { $ref: "#/$defs/Thing" }, minItems: 1 },
    kind: { enum: ["x", "y"] },
    either: { oneOf: [{ type: "string" }, { $ref: "#/$defs/Thing" }] },
    pat: { anyOf: [{ enum: ["a"] }, { type: "string", pattern: "^x-" }] },
    fixed: { const: 1 },
    m: { type: "object", additionalProperties: { type: "string" } },
    n: { type: "integer", minimum: 0, default: 3 },
    nested: { type: "object", properties: { inner: { type: "string" } }, required: ["inner"] },
    weird: { not: { type: "string" } },
  },
  $defs: {
    Thing: { title: "Thing", type: "object", properties: { id: { type: "string" } } },
    Name: { type: "string", minLength: 1 },
  },
};

describe("buildDocsModel", () => {
  const model = buildDocsModel(small, "Root");
  const root = model.sections[0];
  const row = (n: string) => root?.rows.find((r) => r.name === n);

  it("creates root and def sections with anchors", () => {
    expect(model.sections.map((s) => s.id)).toEqual(["def-Root", "def-Thing", "def-Name"]);
    expect(root?.description).toBe("root desc");
  });
  it("resolves refs, arrays and required", () => {
    expect(row("a")).toMatchObject({
      required: true,
      type: { kind: "ref", name: "Thing", href: "#def-Thing" },
    });
    expect(row("list")?.type).toEqual({
      kind: "array",
      item: { kind: "ref", name: "Thing", href: "#def-Thing" },
    });
    expect(row("list")?.constraints).toContain("min items 1");
    expect(row("list")?.required).toBe(false);
  });
  it("handles enums, const, unions, maps", () => {
    expect(row("kind")?.type).toEqual({ kind: "enum", values: ["x", "y"] });
    expect(row("fixed")?.type).toEqual({ kind: "const", value: 1 });
    expect(row("either")?.type.kind).toBe("union");
    expect(row("pat")?.type).toMatchObject({
      kind: "union",
      items: [{ kind: "enum" }, { kind: "text", text: "string (pattern: ^x-)" }],
    });
    expect(row("m")?.type).toEqual({ kind: "map", value: { kind: "text", text: "string" } });
    expect(row("n")?.constraints).toEqual(["min 0", "default: 3"]);
  });
  it("flattens inline objects", () => {
    expect(row("nested.inner")).toMatchObject({ required: true });
  });
  it("renders unknown constructs as raw instead of throwing", () => {
    expect(row("weird")?.type).toEqual({ kind: "raw", json: { not: { type: "string" } } });
    expect(typeOf(42).kind).toBe("raw");
  });
  it("non-object defs get a type and no rows", () => {
    const name = model.sections[2];
    expect(name?.rows).toEqual([]);
    expect(name?.type).toEqual({ kind: "text", text: "string" });
    expect(name?.constraints).toEqual(["min length 1"]);
  });
});

describe("real schemas", () => {
  it("produces a section for every $def with no raw types", () => {
    const model = buildDocsModel(netstackSchema, "NetstackDocument");
    const defs = Object.keys(netstackSchema.$defs);
    expect(model.sections.map((s) => s.name)).toEqual(["NetstackDocument", ...defs]);
    for (const s of model.sections) {
      for (const r of s.rows) expect(hasRaw(r.type), `${s.name}.${r.name}`).toBe(false);
      if (s.type) expect(hasRaw(s.type), s.name).toBe(false);
      expect(s.description, s.name).not.toBe("");
    }
    const device = model.sections.find((s) => s.name === "Device");
    expect(device?.rows.length).toBeGreaterThan(5);
  });
  it("handles the device type schema and keeps conditionals as extras", () => {
    const model = buildDocsModel(deviceTypeSchema, "DeviceType");
    const root = model.sections[0];
    expect(root?.rows.some((r) => r.name === "catalogId" && r.required)).toBe(true);
    expect(Object.keys(root?.extras ?? {})).toEqual(expect.arrayContaining(["if", "then"]));
    for (const r of root?.rows ?? []) expect(hasRaw(r.type), r.name).toBe(false);
  });
});
