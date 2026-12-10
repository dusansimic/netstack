import { describe, expect, it } from "vitest";
import deviceTypeSchema from "../schema/device-type.schema.json";
import schema from "../schema/netstack.schema.json";
import {
  createDocument,
  FORMAT_VERSION,
  SCHEMA_URL,
  validateDeviceType,
  validateSchema,
} from "./index";

function valid() {
  const doc = createDocument("t");
  doc.devices.push({
    id: "d1",
    name: "sw",
    category: "switch-l2",
    ports: [{ id: "p1", name: "1", connector: "rj45" }],
    portGroups: [{ id: "g1", face: "front", origin: { col: 0, row: 0 }, rows: 1, portIds: ["p1"] }],
  });
  // biome-ignore lint/suspicious/noExplicitAny: tests mutate arbitrary JSON
  return JSON.parse(JSON.stringify(doc)) as Record<string, any>;
}

function errorsOf(json: unknown) {
  const r = validateSchema(json);
  if (r.ok) throw new Error("expected invalid");
  return r.errors;
}

describe("schema ids", () => {
  it("SCHEMA_URL matches the schema $id", () => {
    expect(SCHEMA_URL).toBe(schema.$id);
    expect(deviceTypeSchema.$id.startsWith(schema.$id.replace("netstack.schema.json", ""))).toBe(
      true,
    );
  });
  it("device-type refs are relative to its $id", () => {
    const refs = JSON.stringify(deviceTypeSchema).match(/"\$ref":"[^"]+"/g) ?? [];
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(ref).toMatch(/^"\$ref":"(netstack\.schema\.json)?#/);
  });
});

describe("validateSchema", () => {
  it("accepts a valid document", () => {
    expect(validateSchema(valid()).ok).toBe(true);
    expect(validateSchema(createDocument("x")).ok).toBe(true);
  });

  it("accepts the IPv6 address forms parseIp accepts (incl. embedded IPv4)", () => {
    const d = valid();
    const texts = ["10.0.0.1", "fd00::1", "::1.2.3.4", "::ffff:1.2.3.4", "64:ff9b::192.0.2.1"];
    d.networks.push({
      id: "n1",
      name: "lan",
      addresses: texts.map((address, i) => ({ id: `a${i}`, address })),
    });
    expect(validateSchema(d).ok).toBe(true);
    d.networks[0].addresses.push({ id: "bad", address: "10.0.0.1/24" });
    expect(validateSchema(d).ok).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(validateSchema(null).ok).toBe(false);
    expect(validateSchema([]).ok).toBe(false);
  });

  it("rejects a missing required field", () => {
    const d = valid();
    delete d.links;
    expect(errorsOf(d)).toContainEqual({
      path: "",
      message: 'missing required property "links"',
      keyword: "required",
    });
  });

  it("rejects a missing nested required field", () => {
    const d = valid();
    delete d.devices[0].ports[0].connector;
    expect(errorsOf(d)).toContainEqual(
      expect.objectContaining({ path: "/devices/0/ports/0", keyword: "required" }),
    );
  });

  it("rejects unknown properties and points at them", () => {
    const d = valid();
    d.devices[0].bogus = 1;
    expect(errorsOf(d)).toContainEqual({
      path: "/devices/0/bogus",
      message: 'unknown property "bogus"',
      keyword: "additionalProperties",
    });
  });

  it("rejects a bad enum with one readable error and accepts x- values", () => {
    const d = valid();
    d.devices[0].category = "toaster";
    const errs = errorsOf(d);
    expect(errs).toHaveLength(1);
    expect(errs[0]?.path).toBe("/devices/0/category");
    expect(errs[0]?.message).toContain('"router"');
    expect(errs[0]?.message).toContain("x-");

    d.devices[0].category = "x-toaster";
    expect(validateSchema(d).ok).toBe(true);
    d.devices[0].category = "x-Toaster";
    expect(validateSchema(d).ok).toBe(false);
  });

  it("rejects closed enums", () => {
    const d = valid();
    d.devices[0].portGroups[0].numbering = "zigzag";
    expect(errorsOf(d)[0]?.path).toBe("/devices/0/portGroups/0/numbering");
    d.devices[0].portGroups[0].numbering = "serpentine";
    expect(validateSchema(d).ok).toBe(true);
  });

  it("rejects bad id patterns", () => {
    for (const bad of ["", "has space", "slash/id", "x".repeat(129)]) {
      const d = valid();
      d.devices[0].id = bad;
      expect(errorsOf(d).some((e) => e.path === "/devices/0/id")).toBe(true);
    }
    const d = valid();
    d.devices[0].id = "6f1c.a:b_c-d".replace("_", "-");
    expect(validateSchema(d).ok).toBe(true);
  });

  it("rejects a wrong formatVersion major", () => {
    for (const v of ["2.0.0", "0.9.0", "1.0", "1"]) {
      const d = valid();
      d.formatVersion = v;
      expect(errorsOf(d).some((e) => e.path === "/formatVersion")).toBe(true);
    }
    const d = valid();
    d.formatVersion = "1.7.3";
    expect(validateSchema(d).ok).toBe(true);
    expect(FORMAT_VERSION).toBe("1.2.0");
  });

  it("validates extensions namespaces", () => {
    const d = valid();
    d.extensions = { "org.example.tool": { anything: [1, 2] } };
    d.devices[0].extensions = { "com.acme.x": true };
    expect(validateSchema(d).ok).toBe(true);

    d.extensions = { NotANamespace: 1 };
    const errs = errorsOf(d);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ path: "/extensions", keyword: "propertyNames" });
    expect(errs[0]?.message).toContain("NotANamespace");

    d.extensions = { nodots: 1 };
    expect(validateSchema(d).ok).toBe(false);
  });

  it("requires at least one view and two logical endpoints", () => {
    const d = valid();
    d.views = [];
    expect(errorsOf(d)[0]?.path).toBe("/views");
    const e = valid();
    e.logicalLinks = [{ id: "v", kind: "vpn", endpoints: [{ deviceId: "d1" }] }];
    expect(errorsOf(e)[0]?.path).toBe("/logicalLinks/0/endpoints");
  });

  it("checks formats and ranges", () => {
    const d = valid();
    d.devices[0].mgmt = { ipv4: "192.168.1.300" };
    expect(errorsOf(d)[0]?.path).toBe("/devices/0/mgmt/ipv4");
    d.devices[0].mgmt = { ipv4: "192.168.1.2", ipv6: "fd00::1" };
    expect(validateSchema(d).ok).toBe(true);
    d.document.createdAt = "yesterday";
    expect(errorsOf(d)[0]?.path).toBe("/document/createdAt");
    const g = valid();
    g.devices[0].portGroups[0].rows = 9;
    expect(errorsOf(g)[0]?.path).toBe("/devices/0/portGroups/0/rows");
    const n = valid();
    n.networks = [{ id: "n", name: "x", vlanId: 4095 }];
    expect(errorsOf(n)[0]?.path).toBe("/networks/0/vlanId");
  });

  it("requires unique speeds", () => {
    const d = valid();
    d.devices[0].ports[0].speedsMbps = [1000, 1000];
    expect(errorsOf(d)[0]?.path).toBe("/devices/0/ports/0/speedsMbps");
  });

  it("reserves power names (not part of 1.0)", () => {
    const d = valid();
    d.devices[0].powerPorts = [];
    expect(errorsOf(d)[0]?.keyword).toBe("additionalProperties");
    const e = valid();
    e.powerLinks = [];
    expect(validateSchema(e).ok).toBe(false);
  });
});

describe("validateDeviceType", () => {
  const generic = () => ({
    catalogId: "generic/switch-8",
    version: "1",
    name: "8-port switch",
    category: "switch-l2",
    ports: [{ id: "p1", name: "1", connector: "rj45" }],
    portGroups: [{ id: "g", face: "front", origin: { col: 0, row: 0 }, rows: 1, portIds: ["p1"] }],
  });

  it("accepts generic entries without a source", () => {
    expect(validateDeviceType(generic()).ok).toBe(true);
  });

  it("requires a source for branded entries", () => {
    const branded = { ...generic(), vendor: "Acme" };
    const r = validateDeviceType(branded);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContainEqual(expect.objectContaining({ keyword: "required" }));
    expect(validateDeviceType({ ...branded, source: "https://acme.example/ds.pdf" }).ok).toBe(true);
    expect(validateDeviceType({ ...branded, source: "not a url" }).ok).toBe(false);
  });

  it("reuses Port validation from the document schema", () => {
    const bad = generic();
    (bad.ports[0] as Record<string, unknown>).connector = "banana";
    const r = validateDeviceType(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.path).toBe("/ports/0/connector");
  });

  describe("adjustablePorts", () => {
    const adjustable = () => ({
      ...generic(),
      adjustablePorts: [
        {
          id: "rj45",
          label: "RJ45 ports",
          min: 1,
          max: 48,
          prompt: true,
          groups: [
            {
              groupId: "g",
              naming: { prefix: "", start: 1 },
              port: {
                connector: "rj45",
                medium: "copper",
                speedsMbps: [10, 100, 1000],
                role: "access",
              },
            },
          ],
          layout: [
            { minCount: 0, rows: 1 },
            { minCount: 13, rows: 2, gapEvery: 6 },
          ],
        },
      ],
    });

    it("accepts the adjustable port shape", () => {
      const r = validateDeviceType(adjustable());
      expect(r.ok).toBe(true);
    });

    it("rejects unknown keys inside adjustablePorts", () => {
      const bad = adjustable();
      (bad.adjustablePorts[0] as Record<string, unknown>).bogus = 1;
      const r = validateDeviceType(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors[0]?.path).toBe("/adjustablePorts/0/bogus");

      const nested = adjustable();
      (nested.adjustablePorts[0]?.groups[0]?.port as Record<string, unknown>).id = "p1";
      expect(validateDeviceType(nested).ok).toBe(false);
    });
  });
});
