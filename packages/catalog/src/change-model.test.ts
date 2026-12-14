import type { Device, DeviceType, NetstackDocument, Port } from "@netstack/format";
import { createDocument, validateSemantics } from "@netstack/format";
import { describe, expect, it } from "vitest";
import {
  applyModelChange,
  type ModelChangeRefs,
  planModelChange,
  portFamily,
  usedPortIdsOf,
} from "./change-model";
import { brandedTemplates } from "./generated/branded";
import { getTemplate, instantiateTemplate } from "./index";

const tpl = (id: string): DeviceType =>
  (getTemplate(id) ?? brandedTemplates.find((t) => t.catalogId === id)) as DeviceType;

function counter(prefix = "n") {
  let n = 0;
  return () => `${prefix}${++n}`;
}

function port(id: string, name: string, connector: Port["connector"] = "rj45"): Port {
  return { id, name, connector };
}

function box(
  id: string,
  ports: Port[],
  extra: Partial<Device> = {},
  groups?: Device["portGroups"],
): Device {
  return {
    id,
    name: id,
    category: "switch-l2",
    ports,
    portGroups: groups ?? [
      {
        id: "g",
        face: "front",
        origin: { col: 0, row: 0 },
        rows: 1,
        portIds: ports.map((p) => p.id),
      },
    ],
    ...extra,
  };
}

function type(
  ports: Port[],
  groups?: DeviceType["portGroups"],
  extra: Partial<DeviceType> = {},
): DeviceType {
  return {
    catalogId: "test/box",
    version: "1.0.0",
    name: "Test box",
    category: "switch-l2",
    ports,
    portGroups: groups ?? [
      {
        id: "tg",
        face: "front",
        origin: { col: 0, row: 0 },
        rows: 1,
        portIds: ports.map((p) => p.id),
      },
    ],
    ...extra,
  } as DeviceType;
}

const noRefs: ModelChangeRefs = { links: [], logicalLinks: [], networks: [] };

describe("portFamily", () => {
  it("groups connectors", () => {
    expect(portFamily("rj45")).toBe("rj45");
    for (const c of ["sfp", "sfp+", "sfp28", "sfp56", "qsfp+", "qsfp28", "qsfp-dd"] as const) {
      expect(portFamily(c)).toBe("sfp");
    }
    expect(portFamily("wireless")).toBe("wireless");
    for (const c of ["rj45-console", "usb-a", "usb-c"] as const)
      expect(portFamily(c)).toBe("console");
    expect(portFamily("lc")).toBe("other:lc");
    expect(portFamily("x-foo")).toBe("other:x-foo");
    expect(portFamily("lc")).not.toBe(portFamily("sc"));
  });
});

describe("planModelChange mapping", () => {
  it("pass 1 matches same names case-insensitively inside the family", () => {
    const device = box("d", [port("a", "ETH2"), port("b", "eth1")]);
    const template = type([port("t1", "eth1"), port("t2", "Eth2")]);
    const plan = planModelChange(device, template, noRefs);
    expect(plan.ok && plan.mapping).toEqual({ a: 1, b: 0 });
  });

  it("does not match equal names across families", () => {
    const device = box("d", [port("a", "1", "rj45")]);
    const template = type([port("t1", "1", "sfp"), port("t2", "9", "rj45")]);
    const plan = planModelChange(device, template, noRefs);
    expect(plan.ok && plan.mapping).toEqual({ a: 1 });
  });

  it("pass 2 maps the rest by faceplate order inside the family", () => {
    // Faceplate order differs from array order on both sides.
    const device = box("d", [port("a", "x1"), port("b", "x2"), port("c", "x3")], {}, [
      { id: "g", face: "front", origin: { col: 0, row: 0 }, rows: 1, portIds: ["c", "a", "b"] },
    ]);
    const template = type(
      [port("t1", "y1"), port("t2", "y2"), port("t3", "y3")],
      [
        {
          id: "tg",
          face: "front",
          origin: { col: 0, row: 0 },
          rows: 1,
          portIds: ["t3", "t2", "t1"],
        },
      ],
    );
    const plan = planModelChange(device, template, noRefs);
    // c->t3, a->t2, b->t1
    expect(plan.ok && plan.mapping).toEqual({ c: 2, a: 1, b: 0 });
  });

  it("uses group order before port order and appends ports outside any group", () => {
    const device = box("d", [port("a", "1"), port("b", "2"), port("z", "3")], {}, [
      { id: "g", face: "front", origin: { col: 0, row: 0 }, rows: 1, portIds: ["b", "a"] },
    ]);
    const template = type(
      [port("t1", "q1"), port("t2", "q2"), port("t3", "q3")],
      [
        { id: "g1", face: "front", origin: { col: 5, row: 0 }, rows: 1, portIds: ["t2"] },
        { id: "g0", face: "front", origin: { col: 0, row: 0 }, rows: 1, portIds: ["t1"] },
      ],
    );
    const plan = planModelChange(device, template, noRefs);
    // old order b, a, z; new order t2, t1, t3
    expect(plan.ok && plan.mapping).toEqual({ b: 1, a: 0, z: 2 });
  });

  it("leaves ports without a family partner unmapped", () => {
    const device = box("d", [
      port("a", "1"),
      port("w", "wlan", "wireless"),
      port("c", "console", "rj45-console"),
      port("l", "lc1", "lc"),
    ]);
    const template = type([port("t1", "1"), port("t2", "usb", "usb-c"), port("t3", "sc1", "sc")]);
    const plan = planModelChange(device, template, noRefs);
    // console family: rj45-console -> usb-c; lc vs sc are different families; wireless has none.
    expect(plan.ok && plan.mapping).toEqual({ a: 0, w: null, c: 1, l: null });
  });

  it("maps sfp+ onto sfp28 (same family) and drops extra old ports", () => {
    const device = box("d", [port("s1", "sfp1", "sfp+"), port("s2", "sfp2", "sfp+")]);
    const template = type([port("t1", "SFP28-1", "sfp28")]);
    const plan = planModelChange(device, template, noRefs);
    expect(plan.ok && plan.mapping).toEqual({ s1: 0, s2: null });
  });

  it("overrides win over both passes", () => {
    const device = box("d", [port("a", "1"), port("b", "2")]);
    const template = type([port("t1", "1"), port("t2", "2"), port("t3", "3")]);
    const plan = planModelChange(device, template, noRefs, { a: 2 });
    // a is forced to t3; b still matches "2"; auto-mapping never takes t3 for b.
    expect(plan.ok && plan.mapping).toEqual({ a: 2, b: 1 });
  });

  it("an override to null removes the port instead of auto-mapping it", () => {
    const device = box("d", [port("a", "1"), port("b", "2")]);
    const template = type([port("t1", "1"), port("t2", "2")]);
    const plan = planModelChange(device, template, noRefs, { a: null });
    expect(plan.ok && plan.mapping).toEqual({ a: null, b: 1 });
  });

  it("an override may cross families", () => {
    const device = box("d", [port("a", "1", "rj45")]);
    const template = type([port("t1", "1", "rj45"), port("t2", "s", "sfp")]);
    const plan = planModelChange(device, template, noRefs, { a: 1 });
    expect(plan.ok && plan.mapping).toEqual({ a: 1 });
  });

  it("rejects two old ports on one new port", () => {
    const device = box("d", [port("a", "1"), port("b", "2")]);
    const template = type([port("t1", "1"), port("t2", "2")]);
    const plan = planModelChange(device, template, noRefs, { a: 0, b: 0 });
    expect(plan).toEqual({
      ok: false,
      error: "duplicate-target",
      targetIndex: 0,
      portIds: ["a", "b"],
    });
  });

  it("rejects unknown old ports and out-of-range targets", () => {
    const device = box("d", [port("a", "1")]);
    const template = type([port("t1", "1")]);
    expect(planModelChange(device, template, noRefs, { nope: 0 })).toMatchObject({
      ok: false,
      error: "unknown-port",
    });
    expect(planModelChange(device, template, noRefs, { a: 5 })).toMatchObject({
      ok: false,
      error: "unknown-target",
    });
  });
});

/** generic switch (8 ports) with every kind of port reference on port 1..3. */
function scenario() {
  const doc: NetstackDocument = createDocument("t");
  const sw = instantiateTemplate(tpl("generic/switch"), { newId: counter("sw"), name: "core" });
  const other = instantiateTemplate(tpl("generic/pc"), { newId: counter("pc"), name: "pc" });
  doc.devices.push(sw, other);
  const p = (n: number) => sw.ports[n - 1] as Port;
  doc.links.push(
    {
      id: "l1",
      a: { deviceId: sw.id, portId: p(1).id },
      b: { deviceId: other.id, portId: other.ports[0]?.id as string },
    },
    {
      id: "l7",
      a: { deviceId: other.id, portId: other.ports[0]?.id as string },
      b: { deviceId: sw.id, portId: p(7).id },
    },
  );
  doc.logicalLinks.push({
    id: "ll1",
    kind: "lag",
    endpoints: [{ deviceId: sw.id, portId: p(2).id }, { deviceId: other.id }],
    memberLinkIds: ["l7"],
  });
  doc.logicalLinks.push({
    id: "ll2",
    kind: "vpn",
    endpoints: [{ deviceId: sw.id, portId: p(8).id }, { deviceId: other.id }],
  } as never);
  doc.networks.push({
    id: "net",
    name: "lan",
    addresses: [
      { id: "ip1", address: "10.0.0.2", deviceId: sw.id, portId: p(3).id },
      { id: "ip8", address: "10.0.0.3", deviceId: sw.id, portId: p(8).id },
      {
        id: "ip-other",
        address: "10.0.0.4",
        deviceId: other.id,
        portId: other.ports[0]?.id as string,
      },
    ],
  });
  return { doc, sw, other, p };
}

describe("usedPortIdsOf", () => {
  it("collects ports of links, logical endpoints and addresses", () => {
    const { doc, sw, p } = scenario();
    expect(usedPortIdsOf(sw, doc)).toEqual(new Set([p(1).id, p(7).id, p(2).id, p(8).id, p(3).id]));
  });
});

describe("planModelChange effects", () => {
  it("counts removed links, endpoints and addresses of unmapped ports", () => {
    const { doc, sw, p } = scenario();
    // 5-port target: ports 6..8 have no target.
    const template = type(["1", "2", "3", "4", "5"].map((n) => port(`t${n}`, n)));
    const plan = planModelChange(sw, template, doc);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.effects.removedLinkIds).toEqual(["l7"]);
    expect(plan.effects.endpoints).toEqual([{ logicalLinkId: "ll2", endpointIndex: 0 }]);
    expect(plan.effects.addresses).toEqual([{ networkId: "net", addressId: "ip8" }]);
    expect(plan.usedPortIds).toEqual([p(1).id, p(2).id, p(3).id, p(7).id, p(8).id]);
  });

  it("has no effects when every used port keeps a target", () => {
    const { doc, sw } = scenario();
    const plan = planModelChange(sw, tpl("tp-link/tl-sg108e"), doc);
    expect(plan.ok && plan.effects).toEqual({ removedLinkIds: [], endpoints: [], addresses: [] });
  });
});

describe("applyModelChange", () => {
  it("keeps cables on mapped ports and takes the old port ids", () => {
    const { doc, sw, p } = scenario();
    const result = applyModelChange(sw, tpl("tp-link/tl-sg108e"), doc, {}, { newId: counter("x") });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.device.ports.map((x) => x.id)).toEqual(sw.ports.map((x) => x.id));
    expect(result.device.ports.map((x) => x.name)).toEqual(
      tpl("tp-link/tl-sg108e").ports.map((x) => x.name),
    );
    expect(result.device.portGroups.flatMap((g) => g.portIds)).toEqual(sw.ports.map((x) => x.id));
    expect(result.links).toBe(doc.links);
    expect(result.links[0]?.a.portId).toBe(p(1).id);
  });

  it("assigns fresh ids to unmapped new ports, never reusing old ids", () => {
    const device = box("d", [port("n1", "1")]);
    const template = type([port("t1", "1"), port("t2", "2"), port("t3", "3")]);
    const result = applyModelChange(device, template, noRefs, {}, { newId: counter("n") });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const ids = result.device.ports.map((x) => x.id);
    expect(ids[0]).toBe("n1");
    expect(new Set(ids).size).toBe(3);
    expect(ids.slice(1).every((id) => id !== "n1")).toBe(true);
    expect(result.device.portGroups[0]?.portIds).toEqual(ids);
  });

  it("keeps label, description, vlan, enabled and module; takes hardware from the template", () => {
    const old: Port = {
      id: "a",
      name: "1",
      connector: "sfp",
      label: "uplink",
      description: "to rack 2",
      vlan: { untaggedNetworkId: "net" } as never,
      enabled: false,
      module: { type: "sfp-lr" } as never,
      speedsMbps: [1000],
      role: "access",
    };
    const device = box("d", [old]);
    const template = type([
      {
        id: "t1",
        name: "SFP+1",
        connector: "sfp+",
        speedsMbps: [1000, 10000],
        medium: "fiber",
        role: "uplink",
      },
    ]);
    const result = applyModelChange(device, template, noRefs);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.device.ports[0]).toEqual({
      id: "a",
      name: "SFP+1",
      connector: "sfp+",
      speedsMbps: [1000, 10000],
      medium: "fiber",
      role: "uplink",
      label: "uplink",
      description: "to rack 2",
      vlan: old.vlan,
      enabled: false,
      module: old.module,
    });
  });

  it("keeps device fields and replaces model fields", () => {
    const sw = instantiateTemplate(tpl("generic/switch"), { newId: counter("sw"), name: "core" });
    Object.assign(sw, {
      hostname: "core.lan",
      groupId: "room",
      mgmt: { ipv4: "10.0.0.1" },
      serial: "SN1",
      assetTag: "AT1",
      notes: "hello",
      properties: { a: "1" },
      hostId: "host",
    } satisfies Partial<Device>);
    const doc = createDocument("t");
    doc.devices.push(sw);
    const target = tpl("tp-link/tl-sg108e");
    const result = applyModelChange(sw, target, doc);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const d = result.device;
    expect(d).toMatchObject({
      id: sw.id,
      name: "core",
      hostname: "core.lan",
      groupId: "room",
      mgmt: { ipv4: "10.0.0.1" },
      serial: "SN1",
      assetTag: "AT1",
      notes: "hello",
      properties: { a: "1" },
      hostId: "host",
      category: target.category,
      vendor: target.vendor,
      model: target.model,
      formFactor: target.formFactor,
      capabilities: target.capabilities,
      catalogRef: { catalogId: target.catalogId, version: target.version },
      tags: target.tags,
    });
    expect(d.partNumber).toBe(target.partNumber);
    // Inputs stay unchanged.
    expect(sw.catalogRef?.catalogId).toBe("generic/switch");
  });

  it("drops replaced fields the new model does not have", () => {
    const device = box("d", [port("a", "1")], {
      vendor: "Old",
      model: "M",
      partNumber: "P",
      tags: ["x"],
      capabilities: { managed: true },
      formFactor: { rackUnits: 1 },
    });
    const result = applyModelChange(device, type([port("t1", "1")]), noRefs);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const k of [
      "vendor",
      "model",
      "partNumber",
      "tags",
      "capabilities",
      "formFactor",
    ] as const) {
      expect(k in result.device).toBe(false);
    }
  });

  it("updates rack.uHeight only when the rack units change", () => {
    const rack = { groupId: "r", uStart: 3, uHeight: 1, face: "front" as const };
    const device = box("d", [port("a", "1")], { rack, formFactor: { rackUnits: 1 } });
    const taller = applyModelChange(
      device,
      type([port("t1", "1")], undefined, { formFactor: { rackUnits: 2 } }),
      noRefs,
    );
    expect(taller.ok && taller.device.rack).toEqual({ ...rack, uHeight: 2 });
    const same = applyModelChange(
      { ...device, rack: { ...rack, uHeight: 4 } },
      type([port("t1", "1")], undefined, { formFactor: { rackUnits: 1 } }),
      noRefs,
    );
    expect(same.ok && same.device.rack?.uHeight).toBe(4);
    const desktop = applyModelChange(
      device,
      type([port("t1", "1")], undefined, { formFactor: { rackUnits: 3 } }),
      noRefs,
    );
    expect(desktop.ok && desktop.device.rack?.uStart).toBe(3);
  });

  it("removes links of unmapped ports, their logical members, endpoint port ids and address ports", () => {
    const { doc, sw, other, p } = scenario();
    const template = type(["1", "2", "3", "4", "5"].map((n) => port(`t${n}`, n)));
    const result = applyModelChange(sw, template, doc);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.links.map((l) => l.id)).toEqual(["l1"]);
    const ll1 = result.logicalLinks.find((l) => l.id === "ll1");
    expect(ll1?.memberLinkIds).toBeUndefined();
    expect(ll1?.endpoints[0]).toEqual({ deviceId: sw.id, portId: p(2).id });
    const ll2 = result.logicalLinks.find((l) => l.id === "ll2");
    expect(ll2?.endpoints[0]).toEqual({ deviceId: sw.id });
    const addresses = result.networks[0]?.addresses ?? [];
    expect(addresses.find((a) => a.id === "ip8")).toEqual({
      id: "ip8",
      address: "10.0.0.3",
      deviceId: sw.id,
    });
    expect(addresses.find((a) => a.id === "ip1")?.portId).toBe(p(3).id);
    expect(addresses.find((a) => a.id === "ip-other")?.portId).toBe(other.ports[0]?.id);
    // Inputs are not mutated.
    expect(doc.links).toHaveLength(2);
    expect(doc.networks[0]?.addresses?.find((a) => a.id === "ip8")?.portId).toBe(p(8).id);
  });

  it("produces a document without semantic errors", () => {
    const { doc, sw } = scenario();
    const result = applyModelChange(
      sw,
      type(["1", "2", "3", "4", "5"].map((n) => port(`t${n}`, n))),
      doc,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next: NetstackDocument = {
      ...doc,
      devices: doc.devices.map((d) => (d.id === sw.id ? result.device : d)),
      links: result.links,
      logicalLinks: result.logicalLinks,
      networks: result.networks,
    };
    expect(validateSemantics(next).filter((x) => x.severity === "error")).toEqual([]);
  });

  it("uses default port counts of generic templates", () => {
    const device = box("d", [port("a", "1")]);
    const result = applyModelChange(device, tpl("generic/switch-l3"), noRefs);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.device.ports).toHaveLength(tpl("generic/switch-l3").ports.length);
    expect(result.device.ports[0]?.id).toBe("a");
  });

  it("returns planning errors", () => {
    const device = box("d", [port("a", "1"), port("b", "2")]);
    const result = applyModelChange(device, type([port("t1", "1")]), noRefs, { a: 0, b: 0 });
    expect(result).toMatchObject({ ok: false, error: "duplicate-target" });
  });
});
