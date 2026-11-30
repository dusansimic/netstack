import { describe, expect, it } from "vitest";
import {
  createDevice,
  createDocument,
  createLink,
  createPort,
  FORMAT_VERSION,
  newId,
  parseDocument,
  SCHEMA_URL,
  serializeDocument,
  validateSchema,
  validateSemantics,
} from "./index";

describe("factories", () => {
  it("newId yields unique schema-valid ids", () => {
    const a = newId();
    expect(a).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
    expect(newId()).not.toBe(a);
  });

  it("createDocument produces a valid empty document", () => {
    const doc = createDocument("Lab");
    expect(validateSchema(doc).ok).toBe(true);
    expect(doc.$schema).toBe(SCHEMA_URL);
    expect(doc.formatVersion).toBe(FORMAT_VERSION);
    expect(doc.views).toEqual([{ id: "main", name: "Main", nodes: [] }]);
    expect(doc.document.name).toBe("Lab");
    expect(doc.document.createdAt).toBe(doc.document.updatedAt);
    expect(doc.document.generator).toEqual({ name: "netstack-web", version: FORMAT_VERSION });
    expect(createDocument("x", { name: "other", version: "9" }).document.generator.name).toBe(
      "other",
    );
  });

  it("device, port and link factories produce valid entities", () => {
    const doc = createDocument("x");
    const port = createPort({ name: "1", connector: "rj45" });
    const a = createDevice({ name: "a", category: "pc", ports: [port] });
    const b = createDevice({ name: "b", category: "switch-l2", ports: [{ ...port, id: "q" }] });
    doc.devices.push(a, b);
    doc.links.push(
      createLink({ a: { deviceId: a.id, portId: port.id }, b: { deviceId: b.id, portId: "q" } }),
    );
    expect(createDevice({ name: "c", category: "pc" })).toMatchObject({
      ports: [],
      portGroups: [],
    });
    expect(validateSchema(doc).ok).toBe(true);
  });
});

describe("serializeDocument", () => {
  it("orders keys by schema, sorts free maps, omits undefined, ends with newline", () => {
    const doc = createDocument("x");
    doc.devices.push({
      // deliberately scrambled
      portGroups: [],
      ports: [],
      properties: { z: "1", a: "2" },
      extensions: { "org.z.tool": { b: 1, a: 2 }, "org.a.tool": 1 },
      name: "d",
      category: "pc",
      id: "d1",
      notes: undefined,
    });
    const text = serializeDocument(doc);
    expect(text.endsWith("}\n")).toBe(true);
    expect(text).not.toContain("notes");
    const dev = JSON.parse(text).devices[0];
    expect(Object.keys(dev)).toEqual([
      "id",
      "name",
      "category",
      "ports",
      "portGroups",
      "properties",
      "extensions",
    ]);
    expect(Object.keys(dev.properties)).toEqual(["a", "z"]);
    expect(Object.keys(dev.extensions)).toEqual(["org.a.tool", "org.z.tool"]);
    // free-form extension payloads keep their own key order
    expect(Object.keys(dev.extensions["org.z.tool"])).toEqual(["b", "a"]);
    expect(Object.keys(JSON.parse(text)).slice(0, 3)).toEqual([
      "$schema",
      "formatVersion",
      "document",
    ]);
    expect(text.split("\n")[1]).toMatch(/^ {2}"\$schema"/);
  });

  it("keeps array order and is idempotent", () => {
    const doc = createDocument("x");
    doc.groups.push({ name: "B", id: "b", kind: "site" }, { name: "A", id: "a", kind: "site" });
    const once = serializeDocument(doc);
    expect(JSON.parse(once).groups.map((g: { id: string }) => g.id)).toEqual(["b", "a"]);
    expect(serializeDocument(JSON.parse(once))).toBe(once);
  });
});

describe("parseDocument", () => {
  it("reports JSON syntax errors", () => {
    const r = parseDocument("{ nope");
    expect(r.ok).toBe(false);
    expect(r.parseError).toBeTruthy();
    expect(r.doc).toBeUndefined();
  });

  it("reports schema errors", () => {
    const r = parseDocument(JSON.stringify({ formatVersion: "1.0.0" }));
    expect(r.ok).toBe(false);
    expect(r.schemaErrors.length).toBeGreaterThan(0);
    expect(r.problems).toEqual([]);
  });

  it("accepts a valid document", () => {
    const r = parseDocument(serializeDocument(createDocument("x")));
    expect(r).toMatchObject({ ok: true, schemaErrors: [], problems: [], migrationsApplied: [] });
    expect(r.doc?.document.name).toBe("x");
  });
});

describe("validateSemantics (empty document)", () => {
  it("returns no problems", () => {
    expect(validateSemantics(createDocument("x"))).toEqual([]);
  });
});
