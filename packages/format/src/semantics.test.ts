import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type Cable,
  createDevice,
  createDocument,
  createLink,
  createPort,
  type Device,
  type NetstackDocument,
  type Network,
  type Port,
  type PortGroup,
  type Problem,
  SEMANTIC_RULES,
  validateSchema,
  validateSemantics,
} from "./index";
import { connectorsCompatible } from "./semantics/connectors";
import { cableIssues, pdDrawW } from "./semantics/physical";

// --- fixtures ----------------------------------------------------------------------------------

function dev(id: string, ports: Port[], extra: Partial<Device> = {}): Device {
  return createDevice({
    id,
    name: id,
    category: "switch-l2",
    ports,
    portGroups: [
      {
        id: `${id}-g`,
        face: "front",
        origin: { col: 0, row: 0 },
        rows: 1,
        portIds: ports.map((p) => p.id),
      },
    ],
    ...extra,
  });
}
const port = (id: string, extra: Partial<Port> = {}): Port =>
  createPort({ id, name: id.toUpperCase(), connector: "rj45", ...extra });

/** Clean document: two devices, one link, one rack, both devices placed in the view. Zero problems. */
function base(): NetstackDocument {
  const doc = createDocument("t");
  doc.devices.push(
    dev("sw", [port("p1", { speedsMbps: [1000, 10000] }), port("p2"), port("p3")]),
    dev("host", [port("e1", { speedsMbps: [1000] }), port("e2")], { category: "server" }),
  );
  doc.links.push(
    createLink({
      id: "l1",
      a: { deviceId: "sw", portId: "p1" },
      b: { deviceId: "host", portId: "e1" },
      cable: { medium: "copper", category: "cat6", lengthM: 5 },
    }),
  );
  doc.groups.push({ id: "rack", kind: "rack", name: "Rack", heightU: 10 });
  doc.networks.push({ id: "net", name: "mgmt", ipv4Cidr: "10.0.0.0/24" });
  const v = doc.views[0];
  if (!v) throw new Error("view");
  v.nodes.push({ ref: "sw", x: 0, y: 0 }, { ref: "host", x: 100, y: 0 });
  return doc;
}

const clone = <T>(x: T): T => structuredClone(x);
const view = (doc: NetstackDocument) => {
  const v = doc.views[0];
  if (!v) throw new Error("no view");
  return v;
};
const setGateway = (doc: NetstackDocument, id: string) => {
  const n = doc.networks[0];
  if (!n) throw new Error("no network");
  n.gatewayDeviceId = id;
};
const dv = (doc: NetstackDocument, id: string): Device => {
  const d = doc.devices.find((x) => x.id === id);
  if (!d) throw new Error(id);
  return d;
};
const pt = (doc: NetstackDocument, d: string, p: string): Port => {
  const x = dv(doc, d).ports.find((q) => q.id === p);
  if (!x) throw new Error(p);
  return x;
};
const codesOf = (ps: Problem[]) => [...new Set(ps.map((p) => p.code))];
/** Runs semantics and asserts exactly one distinct code, returns its problems. */
function only(doc: NetstackDocument, code: string): Problem[] {
  const ps = validateSemantics(doc);
  expect(codesOf(ps), JSON.stringify(ps, null, 1)).toEqual([code]);
  return ps;
}
function addDevices(doc: NetstackDocument, ...ds: Device[]) {
  doc.devices.push(...ds);
  const v = doc.views[0];
  ds.forEach((d, i) => {
    if (!d.hostId) v?.nodes.push({ ref: d.id, x: 300 + i * 50, y: 0 });
  });
}
function linkUp(
  doc: NetstackDocument,
  id: string,
  a: [string, string],
  b: [string, string],
  extra: object = {},
) {
  doc.links.push(
    createLink({
      id,
      a: { deviceId: a[0], portId: a[1] },
      b: { deviceId: b[0], portId: b[1] },
      ...extra,
    }),
  );
}

describe("clean fixture", () => {
  it("has no problems and is schema-valid", () => {
    expect(validateSchema(base()).ok).toBe(true);
    expect(validateSemantics(base())).toEqual([]);
  });
});

// --- SEM001 ------------------------------------------------------------------------------------

describe("SEM001 duplicate ids", () => {
  const cases: [string, (d: NetstackDocument) => void, string][] = [
    ["device", (d) => d.devices.push(dev("sw", [port("z1")])), "/devices/2/id"],
    ["link", (d) => linkUp(d, "l1", ["sw", "p2"], ["host", "e2"]), "/links/1/id"],
    [
      "logical link",
      (d) => {
        const l = {
          id: "ll",
          kind: "vpn" as const,
          endpoints: [{ deviceId: "sw" }, { deviceId: "host" }] as [
            { deviceId: string },
            { deviceId: string },
          ],
        };
        d.logicalLinks.push(l, clone(l));
      },
      "/logicalLinks/1/id",
    ],
    ["group", (d) => d.groups.push({ id: "rack", kind: "rack", name: "Rack 2" }), "/groups/1/id"],
    ["network", (d) => d.networks.push({ id: "net", name: "dup" }), "/networks/1/id"],
    ["view", (d) => d.views.push({ id: "main", name: "Other", nodes: [] }), "/views/1/id"],
    ["port", (d) => dv(d, "sw").ports.push(port("p1")), "/devices/0/ports/3/id"],
    [
      "port group",
      (d) => {
        const x = dv(d, "sw");
        x.ports.push(port("p9"));
        x.portGroups.push({ ...clone(x.portGroups[0] as PortGroup), portIds: ["p9"] });
      },
      "/devices/0/portGroups/1/id",
    ],
    ["view node", (d) => d.views[0]?.nodes.push({ ref: "sw", x: 5, y: 5 }), "/views/0/nodes/2/ref"],
  ];
  it.each(cases)("duplicate %s", (_n, mutate, path) => {
    const doc = base();
    mutate(doc);
    const ps = validateSemantics(doc).filter((p) => p.code === "SEM001");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe(path);
    expect(ps[0]?.severity).toBe("error");
  });
  it("same port id on different devices is fine", () => {
    expect(validateSemantics(base())).toEqual([]);
  });
});

// --- SEM002 ------------------------------------------------------------------------------------

describe("SEM002 unresolved references", () => {
  const MISSING = "nope";
  const cases: [string, (d: NetstackDocument) => void, string][] = [
    [
      "link device",
      (d) => ((d.links[0] as { a: { deviceId: string } }).a.deviceId = MISSING),
      "/links/0/a/deviceId",
    ],
    [
      "link port",
      (d) => ((d.links[0] as { b: { portId: string } }).b.portId = MISSING),
      "/links/0/b/portId",
    ],
    [
      "link port of other device",
      (d) => ((d.links[0] as { b: { portId: string } }).b.portId = "p2"),
      "/links/0/b/portId",
    ],
    [
      "logical endpoint device",
      (d) =>
        d.logicalLinks.push({
          id: "ll",
          kind: "vpn",
          endpoints: [{ deviceId: MISSING }, { deviceId: "sw" }],
        }),
      "/logicalLinks/0/endpoints/0/deviceId",
    ],
    [
      "logical endpoint port",
      (d) =>
        d.logicalLinks.push({
          id: "ll",
          kind: "vpn",
          endpoints: [{ deviceId: "sw", portId: MISSING }, { deviceId: "host" }],
        }),
      "/logicalLinks/0/endpoints/0/portId",
    ],
    [
      "member link",
      (d) =>
        d.logicalLinks.push({
          id: "ll",
          kind: "lag",
          endpoints: [{ deviceId: "sw" }, { deviceId: "host" }],
          memberLinkIds: ["l1", MISSING],
        }),
      "/logicalLinks/0/memberLinkIds/1",
    ],
    [
      "logical link network",
      (d) =>
        d.logicalLinks.push({
          id: "ll",
          kind: "vpn",
          endpoints: [{ deviceId: "sw" }, { deviceId: "host" }],
          networkId: MISSING,
        }),
      "/logicalLinks/0/networkId",
    ],
    ["hostId", (d) => (dv(d, "host").hostId = MISSING), "/devices/1/hostId"],
    ["groupId", (d) => (dv(d, "host").groupId = MISSING), "/devices/1/groupId"],
    [
      "rack group missing",
      (d) => (dv(d, "host").rack = { groupId: MISSING, uStart: 1, uHeight: 1, face: "front" }),
      "/devices/1/rack/groupId",
    ],
    [
      "rack group not a rack",
      (d) => {
        d.groups.push({ id: "room", kind: "room", name: "Room" });
        dv(d, "host").rack = { groupId: "room", uStart: 1, uHeight: 1, face: "front" };
      },
      "/devices/1/rack/groupId",
    ],
    [
      "mgmt network",
      (d) => (dv(d, "host").mgmt = { networkId: MISSING }),
      "/devices/1/mgmt/networkId",
    ],
    [
      "untagged network",
      (d) => (pt(d, "sw", "p2").vlan = { untaggedNetworkId: MISSING }),
      "/devices/0/ports/1/vlan/untaggedNetworkId",
    ],
    [
      "tagged network",
      (d) => (pt(d, "sw", "p2").vlan = { taggedNetworkIds: ["net", MISSING] }),
      "/devices/0/ports/1/vlan/taggedNetworkIds/1",
    ],
    [
      "parent port",
      (d) => (pt(d, "sw", "p2").parentPortId = MISSING),
      "/devices/0/ports/1/parentPortId",
    ],
    [
      "group parent",
      (d) => d.groups.push({ id: "g2", kind: "zone", name: "Z", parentId: MISSING }),
      "/groups/1/parentId",
    ],
    ["gateway", (d) => setGateway(d, MISSING), "/networks/0/gatewayDeviceId"],
    [
      "port group port",
      (d) => dv(d, "sw").portGroups[0]?.portIds.push(MISSING),
      "/devices/0/portGroups/0/portIds/3",
    ],
    [
      "view node ref",
      (d) => d.views[0]?.nodes.push({ ref: MISSING, x: 0, y: 0 }),
      "/views/0/nodes/2/ref",
    ],
    [
      "view node parent missing",
      (d) => d.views[0]?.nodes.push({ ref: "rack", x: 0, y: 0, parentRef: MISSING }),
      "/views/0/nodes/2/parentRef",
    ],
    [
      "view node parent without node",
      (d) => {
        d.views[0]?.nodes.push({ ref: "rack", x: 0, y: 0 });
        d.views[0]?.nodes.splice(0, 1, { ref: "sw", x: 0, y: 0, parentRef: "host" });
        d.views[0]?.nodes.splice(1, 1);
      },
      "/views/0/nodes/0/parentRef",
    ],
    ["view edge ref", (d) => (view(d).edges = [{ ref: MISSING }]), "/views/0/edges/0/ref"],
  ];
  it.each(cases)("%s", (_n, mutate, path) => {
    const doc = base();
    mutate(doc);
    const ps = validateSemantics(doc).filter((p) => p.code === "SEM002");
    expect(ps.map((p) => p.path)).toEqual([path]);
    expect(ps[0]?.severity).toBe("error");
  });

  it("accepts valid references of every kind", () => {
    const doc = base();
    doc.groups.push({ id: "room", kind: "room", name: "Room" });
    dv(doc, "sw").rack = { groupId: "rack", uStart: 1, uHeight: 1, face: "front" };
    dv(doc, "sw").groupId = "room";
    dv(doc, "host").mgmt = { networkId: "net" };
    pt(doc, "sw", "p2").vlan = { untaggedNetworkId: "net", taggedNetworkIds: ["net"] };
    doc.logicalLinks.push({
      id: "ll",
      kind: "lag",
      endpoints: [{ deviceId: "sw", portId: "p1" }, { deviceId: "host" }],
      memberLinkIds: ["l1"],
      networkId: "net",
    });
    setGateway(doc, "sw");
    addDevices(doc, dev("vm", [], { hostId: "host", category: "vm" }));
    doc.views[0]?.nodes.push({ ref: "vm", x: 1, y: 1, parentRef: "host" });
    view(doc).edges = [{ ref: "l1" }, { ref: "ll" }];
    expect(validateSemantics(doc).filter((p) => p.code === "SEM002")).toEqual([]);
  });

  it("does not report the same broken reference as a second code", () => {
    const doc = base();
    (doc.links[0] as { a: { deviceId: string } }).a.deviceId = "nope";
    expect(codesOf(validateSemantics(doc).filter((p) => p.severity !== "info"))).toEqual([
      "SEM002",
    ]);
  });
});

// --- SEM003 / SEM006 ---------------------------------------------------------------------------

describe("SEM003 shared ports", () => {
  it("flags a port used by two links with a readable message", () => {
    const doc = base();
    linkUp(doc, "l2", ["sw", "p1"], ["host", "e2"]);
    const ps = only(doc, "SEM003");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.message).toBe('Port "sw:P1" is used by 2 links');
    expect(ps[0]?.path).toBe("/links/1/a/portId");
    expect(ps[0]?.entityIds).toEqual(["sw", "p1", "l1", "l2"]);
  });
  it("counts three links once", () => {
    const doc = base();
    linkUp(doc, "l2", ["sw", "p1"], ["host", "e2"]);
    linkUp(doc, "l3", ["sw", "p1"], ["sw", "p3"]);
    const ps = validateSemantics(doc).filter((p) => p.code === "SEM003");
    expect(ps.map((p) => p.message)).toEqual(['Port "sw:P1" is used by 3 links']);
  });
  it("distinct ports on one device are fine", () => {
    const doc = base();
    linkUp(doc, "l2", ["sw", "p2"], ["host", "e2"]);
    expect(validateSemantics(doc)).toEqual([]);
  });
});

describe("SEM006 self link", () => {
  it("flags a link from a port to itself (and nothing else)", () => {
    const doc = base();
    linkUp(doc, "l2", ["sw", "p2"], ["sw", "p2"]);
    const ps = only(doc, "SEM006");
    expect(ps[0]?.path).toBe("/links/1");
  });
  it("a link between two ports of one device is fine", () => {
    const doc = base();
    linkUp(doc, "l2", ["sw", "p2"], ["sw", "p3"]);
    expect(validateSemantics(doc)).toEqual([]);
  });
});

// --- SEM004 ------------------------------------------------------------------------------------

describe("SEM004 cycles", () => {
  it("device hostId pointing to itself", () => {
    const doc = base();
    dv(doc, "host").hostId = "host";
    const ps = validateSemantics(doc).filter((p) => p.code === "SEM004");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/devices/1/hostId");
  });
  it("device hostId cycle of three is reported once", () => {
    const doc = base();
    addDevices(doc, dev("c", []));
    dv(doc, "sw").hostId = "host";
    dv(doc, "host").hostId = "c";
    dv(doc, "c").hostId = "sw";
    const ps = validateSemantics(doc).filter((p) => p.code === "SEM004");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.entityIds).toEqual(["c", "host", "sw"]);
    expect(ps[0]?.path).toBe("/devices/0/hostId");
  });
  it("group parent cycle", () => {
    const doc = base();
    doc.groups.push(
      { id: "g1", kind: "zone", name: "G1", parentId: "g2" },
      { id: "g2", kind: "zone", name: "G2", parentId: "g1" },
    );
    const ps = only(doc, "SEM004");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/groups/1/parentId");
  });
  it("view parentRef cycle and self parent", () => {
    const doc = base();
    view(doc).nodes = [
      { ref: "sw", x: 0, y: 0, parentRef: "host" },
      { ref: "host", x: 0, y: 0, parentRef: "sw" },
    ];
    expect(only(doc, "SEM004")).toHaveLength(1);
    const doc2 = base();
    view(doc2).nodes[0] = { ref: "sw", x: 0, y: 0, parentRef: "sw" };
    expect(only(doc2, "SEM004")).toHaveLength(1);
  });
  it("acyclic chains are fine", () => {
    const doc = base();
    addDevices(doc, dev("vm", [], { hostId: "host" }), dev("ct", [], { hostId: "vm" }));
    doc.groups.push(
      { id: "g1", kind: "zone", name: "G1" },
      { id: "g2", kind: "zone", name: "G2", parentId: "g1" },
    );
    view(doc).nodes.push(
      { ref: "vm", x: 0, y: 0, parentRef: "host" },
      { ref: "ct", x: 0, y: 0, parentRef: "vm" },
    );
    expect(validateSemantics(doc)).toEqual([]);
  });
});

// --- SEM005 ------------------------------------------------------------------------------------

describe("SEM005 port group membership", () => {
  it("port in no group", () => {
    const doc = base();
    dv(doc, "sw").portGroups[0]?.portIds.pop();
    const ps = only(doc, "SEM005");
    expect(ps[0]?.path).toBe("/devices/0/ports/2");
  });
  it("port in two groups", () => {
    const doc = base();
    const d = dv(doc, "sw");
    d.portGroups.push({
      id: "g2",
      face: "rear",
      origin: { col: 0, row: 0 },
      rows: 1,
      portIds: ["p1"],
    });
    const ps = only(doc, "SEM005");
    expect(ps[0]?.path).toBe("/devices/0/portGroups/1/portIds/0");
  });
  it("port listed twice in one group", () => {
    const doc = base();
    dv(doc, "sw").portGroups[0]?.portIds.push("p1");
    const ps = only(doc, "SEM005");
    expect(ps).toHaveLength(1);
  });
  it("portless device is fine", () => {
    const doc = base();
    addDevices(doc, dev("vm", [], { hostId: "host" }));
    expect(validateSemantics(doc)).toEqual([]);
  });
});

// --- SEM101 ------------------------------------------------------------------------------------

describe("SEM101 connector compatibility", () => {
  type Module = NonNullable<Port["module"]>;
  const fiber: Module = { type: "SR", medium: "fiber" };
  const cu: Module = { type: "T", medium: "copper" };
  const dac: Module = { type: "DAC", medium: "dac" };
  type End = [string, Module?];
  const matrix: [End, End, Cable["medium"] | undefined, boolean][] = [
    [["rj45"], ["rj45"], "copper", true],
    [["rj45"], ["rj45"], undefined, true],
    [["sfp+"], ["sfp+"], undefined, false],
    [["sfp+"], ["sfp+"], "fiber-mm", false],
    [["sfp+"], ["sfp+"], "dac", true],
    [["qsfp28"], ["qsfp28"], "aoc", true],
    [["sfp28"], ["sfp+"], "dac", true],
    [["sfp+", fiber], ["sfp+", fiber], "fiber-mm", true],
    [["sfp+", fiber], ["sfp28", fiber], "fiber-sm", true],
    [["sfp+", cu], ["sfp+", cu], "copper", true],
    [["sfp+", dac], ["sfp+", dac], undefined, true],
    [["sfp+", fiber], ["sfp+", cu], "fiber-mm", false],
    [["sfp+", fiber], ["sfp+"], "fiber-mm", false],
    [["sfp+", cu], ["rj45"], "copper", true],
    [["rj45"], ["sfp+", cu], "copper", true],
    [["sfp+"], ["rj45"], "copper", false],
    [["sfp+", fiber], ["rj45"], "copper", false],
    [["sfp+", dac], ["rj45"], "copper", false],
    [["sfp+", fiber], ["lc"], "fiber-mm", true],
    [["lc"], ["sfp+", fiber], "fiber-mm", true],
    [["sfp+", cu], ["lc"], "fiber-mm", false],
    [["sfp+"], ["lc"], "fiber-mm", false],
    [["lc"], ["lc"], "fiber-mm", true],
    [["lc"], ["sc"], "fiber-sm", true],
    [["lc"], ["rj45"], "copper", false],
    [["rj45-console"], ["rj45"], "console", true],
    [["rj45-console"], ["rj45"], "copper", false],
    [["rj45-console"], ["rj45"], undefined, false],
    [["usb-c"], ["usb-a"], "console", true],
    [["usb-c"], ["usb-a"], "copper", false],
    [["usb-a"], ["rj45-console"], "console", true],
    [["usb-c"], ["sfp+"], "console", false],
    [["coax-f"], ["coax-f"], undefined, true],
    [["coax-f"], ["rj45"], undefined, false],
    [["virtual"], ["virtual"], undefined, true],
    [["virtual"], ["rj45"], undefined, false],
    [["wireless"], ["wireless"], undefined, false],
    [["wireless"], ["rj45"], undefined, false],
    [["none"], ["none"], undefined, false],
    [["none"], ["rj45"], undefined, false],
    [["x-weird"], ["rj45"], undefined, true],
    [["x-weird"], ["x-other"], undefined, true],
  ];
  it.each(matrix)("%j <-> %j via %s -> %s", (a, b, cable, ok) => {
    const mk = (e: End) => ({
      connector: e[0] as Port["connector"],
      ...(e[1] ? { module: e[1] } : {}),
    });
    expect(connectorsCompatible(mk(a), mk(b), cable)).toBe(ok);
    expect(connectorsCompatible(mk(b), mk(a), cable)).toBe(ok);
  });

  it("reports an incompatible link", () => {
    const doc = base();
    pt(doc, "sw", "p2").connector = "sfp+";
    linkUp(doc, "l2", ["sw", "p2"], ["host", "e2"], {
      cable: { medium: "copper", category: "cat6" },
    });
    const ps = only(doc, "SEM101");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/links/1");
    expect(ps[0]?.message).toContain("sw:P2");
  });
  it("reports wireless ports in physical links, once per wireless end", () => {
    const doc = base();
    pt(doc, "sw", "p2").connector = "wireless";
    pt(doc, "host", "e2").connector = "wireless";
    linkUp(doc, "l2", ["sw", "p2"], ["host", "e2"]);
    const ps = only(doc, "SEM101");
    expect(ps.map((p) => p.path)).toEqual(["/links/1/a/portId", "/links/1/b/portId"]);
  });
  it("accepts a DAC between cages", () => {
    const doc = base();
    pt(doc, "sw", "p2").connector = "qsfp28";
    pt(doc, "host", "e2").connector = "qsfp28";
    linkUp(doc, "l2", ["sw", "p2"], ["host", "e2"], { cable: { medium: "dac", lengthM: 2 } });
    expect(validateSemantics(doc)).toEqual([]);
  });
});

// --- SEM102 ------------------------------------------------------------------------------------

describe("SEM102 speeds", () => {
  it("no common speed", () => {
    const doc = base();
    pt(doc, "sw", "p1").speedsMbps = [10000];
    const ps = only(doc, "SEM102");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/links/0");
  });
  it("negotiated speed not supported by a declaring port", () => {
    const doc = base();
    (doc.links[0] as { negotiatedSpeedMbps?: number }).negotiatedSpeedMbps = 10000;
    const ps = only(doc, "SEM102");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/links/0/negotiatedSpeedMbps");
    expect(ps[0]?.message).toContain("host:E1");
  });
  it("overlap, undeclared speeds and supported negotiated speed are fine", () => {
    const doc = base();
    (doc.links[0] as { negotiatedSpeedMbps?: number }).negotiatedSpeedMbps = 1000;
    expect(validateSemantics(doc)).toEqual([]);
    delete pt(doc, "host", "e1").speedsMbps;
    pt(doc, "sw", "p1").speedsMbps = [10000];
    expect(validateSemantics(doc).filter((p) => p.code === "SEM102")).toHaveLength(1); // negotiated 1000 not in [10000]
    delete (doc.links[0] as { negotiatedSpeedMbps?: number }).negotiatedSpeedMbps;
    expect(validateSemantics(doc)).toEqual([]);
  });
});

// --- SEM103 ------------------------------------------------------------------------------------

describe("SEM103 PoE", () => {
  const pse = (std: "802.3af" | "802.3at" | "802.3bt-type3"): Partial<Port> => ({
    poe: { role: "pse", standard: std },
  });
  const pd = (std: "802.3af" | "802.3at" | "802.3bt-type3", budgetW?: number): Partial<Port> => ({
    poe: { role: "pd", standard: std, ...(budgetW ? { budgetW } : {}) },
  });

  function withPoe(sw: Partial<Port>, ap: Partial<Port>, budget?: number) {
    const doc = base();
    Object.assign(pt(doc, "sw", "p2"), sw);
    Object.assign(pt(doc, "host", "e2"), ap);
    if (budget !== undefined) dv(doc, "sw").capabilities = { poeBudgetW: budget };
    linkUp(doc, "l2", ["sw", "p2"], ["host", "e2"]);
    return doc;
  }

  it("clean PoE link", () => {
    expect(validateSemantics(withPoe(pse("802.3at"), pd("802.3at"), 100))).toEqual([]);
  });
  it("PD linked to a non-PSE port", () => {
    const ps = only(withPoe({}, pd("802.3at")), "SEM103");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/links/1");
  });
  it("PD linked to another PD port", () => {
    expect(only(withPoe(pd("802.3af"), pd("802.3af")), "SEM103").length).toBeGreaterThan(0);
  });
  it("PSE standard lower than PD standard", () => {
    const ps = only(withPoe(pse("802.3af"), pd("802.3bt-type3")), "SEM103");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.message).toContain("802.3af");
  });
  it("PSE standard equal or higher is fine", () => {
    expect(validateSemantics(withPoe(pse("802.3bt-type3"), pd("802.3at")))).toEqual([]);
  });
  it("budget exceeded by default standard draw", () => {
    const ps = only(withPoe(pse("802.3at"), pd("802.3at"), 20), "SEM103");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/devices/0/capabilities/poeBudgetW");
  });
  it("explicit PD budgetW overrides the standard maximum", () => {
    expect(validateSemantics(withPoe(pse("802.3at"), pd("802.3at", 10), 20))).toEqual([]);
    expect(only(withPoe(pse("802.3at"), pd("802.3at", 25), 20), "SEM103")).toHaveLength(1);
  });
  it("PD draw above the per-port PSE budgetW is flagged", () => {
    const pseBudget = (w: number): Partial<Port> => ({
      poe: { role: "pse", standard: "802.3bt-type3", budgetW: w },
    });
    const ps = only(withPoe(pseBudget(30), pd("802.3bt-type3")), "SEM103");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/links/1");
    expect(ps[0]?.message).toContain("at most 30 W");
  });
  it("PD draw within the per-port PSE budgetW is clean; no budgetW is unchanged", () => {
    const withBudget = (w: number): Partial<Port> => ({
      poe: { role: "pse", standard: "802.3at", budgetW: w },
    });
    expect(validateSemantics(withPoe(withBudget(30), pd("802.3at")))).toEqual([]);
    expect(validateSemantics(withPoe(pse("802.3at"), pd("802.3at")))).toEqual([]);
  });
  it("draw sums across ports and ignores a missing budget", () => {
    const doc = withPoe(pse("802.3at"), pd("802.3at"), 40);
    Object.assign(pt(doc, "sw", "p3"), pse("802.3at"));
    addDevices(doc, dev("ap2", [port("e1", pd("802.3at"))]));
    linkUp(doc, "l3", ["sw", "p3"], ["ap2", "e1"]);
    expect(only(doc, "SEM103")).toHaveLength(1); // 60 W > 40 W
    delete dv(doc, "sw").capabilities;
    expect(validateSemantics(doc)).toEqual([]);
  });
  it.each([
    [{ role: "pd", standard: "802.3af" }, 15.4],
    [{ role: "pd", standard: "802.3at" }, 30],
    [{ role: "pd", standard: "802.3bt-type3" }, 60],
    [{ role: "pd", standard: "802.3bt-type4" }, 90],
    [{ role: "pd", standard: "passive-24v" }, 24],
    [{ role: "pd", standard: "passive-48v" }, 48],
    [{ role: "pd", standard: "x-custom" }, 15.4],
    [{ role: "pd" }, 15.4],
    [{ role: "pd", standard: "802.3at", budgetW: 7 }, 7],
  ] as const)("PD draw %j is %s W", (poe, w) => {
    expect(pdDrawW(port("x", { poe: poe as Port["poe"] }))).toBe(w);
  });
});

// --- SEM104 ------------------------------------------------------------------------------------

describe("SEM104 cable limits", () => {
  const copper = (category: string, lengthM?: number): Cable => ({
    medium: "copper",
    category: category as Cable["category"],
    ...(lengthM !== undefined ? { lengthM } : {}),
  });
  const fiberC = (category: string, lengthM: number): Cable => ({
    medium: category === "os2" ? "fiber-sm" : "fiber-mm",
    category: category as Cable["category"],
    lengthM,
  });
  const table: [string, Cable, number | undefined, number][] = [
    ["cat5 at 100M", copper("cat5", 10), 100, 0],
    ["cat5 at 1G", copper("cat5", 10), 1000, 1],
    ["cat5e at 1G", copper("cat5e", 10), 1000, 0],
    ["cat5e at 2.5G", copper("cat5e", 10), 2500, 0],
    ["cat5e at 5G", copper("cat5e", 10), 5000, 1],
    ["cat6 at 10G 55 m", copper("cat6", 55), 10000, 0],
    ["cat6 at 10G 56 m", copper("cat6", 56), 10000, 1],
    ["cat6 at 1G 90 m", copper("cat6", 90), 1000, 0],
    ["cat6 at 25G", copper("cat6", 5), 25000, 1],
    ["cat6a at 10G 100 m", copper("cat6a", 100), 10000, 0],
    ["cat7 at 10G", copper("cat7", 50), 10000, 0],
    ["cat8 at 40G 30 m", copper("cat8", 30), 40000, 0],
    ["cat8 at 40G 31 m", copper("cat8", 31), 40000, 1],
    ["cat8 at 10G 50 m", copper("cat8", 50), 10000, 0],
    ["cat8 at 100G", copper("cat8", 2), 100000, 1],
    ["copper 100 m", copper("cat6a", 100), 1000, 0],
    ["copper 101 m", copper("cat6a", 101), 1000, 1],
    ["copper 101 m, no speed", copper("cat6a", 101), undefined, 1],
    ["unknown category skipped", copper("x-weird", 50), 100000, 0],
    ["no length", copper("cat6", undefined), 10000, 0],
    ["om3 300 m 10G", fiberC("om3", 300), 10000, 0],
    ["om3 301 m 10G", fiberC("om3", 301), 10000, 1],
    ["om3 301 m 1G", fiberC("om3", 301), 1000, 0],
    ["om4 400 m 25G", fiberC("om4", 400), 25000, 0],
    ["om4 401 m 10G", fiberC("om4", 401), 10000, 1],
    ["om5 401 m 10G", fiberC("om5", 401), 10000, 1],
    ["os2 10 km", fiberC("os2", 10000), 10000, 0],
    ["dac 7 m", { medium: "dac", lengthM: 7 }, 25000, 0],
    ["dac 8 m", { medium: "dac", lengthM: 8 }, 25000, 1],
    ["aoc 30 m", { medium: "aoc", lengthM: 30 }, 25000, 0],
  ];
  it.each(table)("%s", (_n, cable, speed, expected) => {
    expect(cableIssues(cable, speed)).toHaveLength(expected);
  });

  it("uses negotiated speed, else max common speed, else skips", () => {
    const doc = base();
    // sw p1 [1000,10000], host e1 [1000]; cat5 -> max common is 1000 -> too fast for cat5.
    (doc.links[0] as { cable: Cable }).cable = copper("cat5", 5);
    const ps = only(doc, "SEM104");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/links/0/cable/category");
    // negotiated 100 -> fine for cat5
    (doc.links[0] as { negotiatedSpeedMbps?: number }).negotiatedSpeedMbps = 100;
    pt(doc, "sw", "p1").speedsMbps = [100, 1000];
    pt(doc, "host", "e1").speedsMbps = [100, 1000];
    expect(validateSemantics(doc)).toEqual([]);
    // no declared speeds, no negotiated: skip speed checks
    delete (doc.links[0] as { negotiatedSpeedMbps?: number }).negotiatedSpeedMbps;
    delete pt(doc, "sw", "p1").speedsMbps;
    expect(validateSemantics(doc)).toEqual([]);
  });
  it("reports over-long copper", () => {
    const doc = base();
    (doc.links[0] as { cable: Cable }).cable = copper("cat6", 120);
    const ps = only(doc, "SEM104");
    expect(ps[0]?.path).toBe("/links/0/cable/lengthM");
  });
});

// --- SEM105 ------------------------------------------------------------------------------------

describe("SEM105 racks", () => {
  const place = (uStart: number, uHeight: number, face: "front" | "rear" = "front") => ({
    groupId: "rack",
    uStart,
    uHeight,
    face,
  });
  it("overlapping devices", () => {
    const doc = base();
    dv(doc, "sw").rack = place(3, 2); // U3-U4
    dv(doc, "host").rack = place(4, 1); // U4
    const ps = only(doc, "SEM105");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/devices/1/rack");
    expect(ps[0]?.entityIds).toEqual(["sw", "host", "rack"]);
  });
  it("adjacent devices, same range on other faces and other racks are fine", () => {
    const doc = base();
    doc.groups.push({ id: "rack2", kind: "rack", name: "R2" });
    dv(doc, "sw").rack = place(3, 2);
    dv(doc, "host").rack = place(5, 1);
    expect(validateSemantics(doc)).toEqual([]);
    dv(doc, "host").rack = place(3, 2, "rear");
    expect(validateSemantics(doc)).toEqual([]);
    dv(doc, "host").rack = { ...place(3, 2), groupId: "rack2" };
    expect(validateSemantics(doc)).toEqual([]);
  });
  it("device taller than the rack", () => {
    const doc = base();
    dv(doc, "sw").rack = place(9, 2); // U9-U10 fits 10U
    expect(validateSemantics(doc)).toEqual([]);
    dv(doc, "sw").rack = place(10, 2); // U10-U11
    const ps = only(doc, "SEM105");
    expect(ps[0]?.path).toBe("/devices/0/rack");
  });
  it("rack without heightU has no limit", () => {
    const doc = base();
    delete doc.groups[0]?.heightU;
    dv(doc, "sw").rack = place(100, 4);
    expect(validateSemantics(doc)).toEqual([]);
  });
  it("many devices: overlaps found regardless of document order", () => {
    const doc = base();
    dv(doc, "sw").rack = place(1, 10);
    dv(doc, "host").rack = place(2, 1);
    addDevices(doc, dev("x", [], { rack: place(5, 1) }));
    expect(validateSemantics(doc).filter((p) => p.code === "SEM105")).toHaveLength(2);
  });
});

// --- SEM106 ------------------------------------------------------------------------------------

describe("SEM106 management addresses", () => {
  it("duplicate IPv4", () => {
    const doc = base();
    dv(doc, "sw").mgmt = { ipv4: "10.0.0.5" };
    dv(doc, "host").mgmt = { ipv4: "10.0.0.5" };
    const ps = only(doc, "SEM106");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.path).toBe("/devices/1/mgmt/ipv4");
    expect(ps[0]?.entityIds).toEqual(["sw", "host"]);
  });
  it("duplicate IPv6 compares case-insensitively", () => {
    const doc = base();
    dv(doc, "sw").mgmt = { ipv6: "FD00::1" };
    dv(doc, "host").mgmt = { ipv6: "fd00::1" };
    expect(only(doc, "SEM106")).toHaveLength(1);
  });
  it("distinct addresses are fine", () => {
    const doc = base();
    dv(doc, "sw").mgmt = { ipv4: "10.0.0.5", ipv6: "fd00::1" };
    dv(doc, "host").mgmt = { ipv4: "10.0.0.6", ipv6: "fd00::2" };
    expect(validateSemantics(doc)).toEqual([]);
  });
  it("IPv4 outside the management network", () => {
    const doc = base();
    dv(doc, "sw").mgmt = { ipv4: "10.0.1.5", networkId: "net" };
    const ps = only(doc, "SEM106");
    expect(ps[0]?.path).toBe("/devices/0/mgmt/ipv4");
    dv(doc, "sw").mgmt = { ipv4: "10.0.0.5", networkId: "net" };
    expect(validateSemantics(doc)).toEqual([]);
  });
  it("skips the check without a network CIDR or with unparsable data", () => {
    const doc = base();
    dv(doc, "sw").mgmt = { ipv4: "not-an-ip", networkId: "net" };
    expect(validateSemantics(doc)).toEqual([]);
    delete doc.networks[0]?.ipv4Cidr;
    dv(doc, "sw").mgmt = { ipv4: "1.2.3.4", networkId: "net" };
    expect(validateSemantics(doc)).toEqual([]);
  });
  it("IPv6 duplicates compare canonically", () => {
    const doc = base();
    dv(doc, "sw").mgmt = { ipv6: "2001:db8::1" };
    dv(doc, "host").mgmt = { ipv6: "2001:0DB8:0:0:0:0:0:1" };
    expect(only(doc, "SEM106")).toHaveLength(1);
  });
});

// --- SEM109 / SEM110 ---------------------------------------------------------------------------

function ipamDoc(): NetstackDocument {
  const doc = base();
  const net = doc.networks[0];
  if (!net) throw new Error("net");
  net.ipv6Cidr = "fd00:10::/64";
  net.addresses = [
    { id: "a1", address: "10.0.0.1", deviceId: "sw", portId: "p1", status: "active" },
    { id: "a2", address: "fd00:10::2", deviceId: "host" },
    { id: "a3", address: "10.0.0.150", status: "dhcp" },
  ];
  net.ranges = [{ id: "r1", start: "10.0.0.100", end: "10.0.0.200", purpose: "dhcp" }];
  return doc;
}
const net0 = (doc: NetstackDocument): Network => {
  const n = doc.networks[0];
  if (!n) throw new Error("no network");
  return n;
};

describe("IPAM", () => {
  it("clean IPAM document has no problems and passes the schema", () => {
    const doc = ipamDoc();
    expect(validateSchema(doc).ok).toBe(true);
    expect(validateSemantics(doc)).toEqual([]);
  });

  it("schema: portId requires deviceId, unknown keys and bad addresses are rejected", () => {
    const doc = ipamDoc();
    net0(doc).addresses = [{ id: "x", address: "10.0.0.9", portId: "p1" }];
    expect(validateSchema(doc).ok).toBe(false);
    net0(doc).addresses = [{ id: "x", address: "not an ip" }];
    expect(validateSchema(doc).ok).toBe(false);
    net0(doc).addresses = [{ id: "x", address: "10.0.0.9", status: "x-lab" }];
    expect(validateSchema(doc).ok).toBe(true);
    net0(doc).addresses = [{ id: "x", address: "10.0.0.9", status: "weird" as "x-weird" }];
    expect(validateSchema(doc).ok).toBe(false);
  });

  describe("SEM001 / SEM002", () => {
    it("duplicate address and range ids across networks", () => {
      const doc = ipamDoc();
      doc.networks.push({
        id: "n2",
        name: "n2",
        ipv4Cidr: "10.1.0.0/24",
        addresses: [{ id: "a1", address: "10.1.0.1" }],
        ranges: [{ id: "r1", start: "10.1.0.10", end: "10.1.0.20", purpose: "static" }],
      });
      const ps = only(doc, "SEM001");
      expect(ps.map((p) => p.path)).toEqual([
        "/networks/1/addresses/0/id",
        "/networks/1/ranges/0/id",
      ]);
      // an address and a range sharing an id also clash
      const doc2 = ipamDoc();
      net0(doc2).ranges = [{ id: "a1", start: "10.0.0.100", end: "10.0.0.110", purpose: "dhcp" }];
      expect(only(doc2, "SEM001")).toHaveLength(1);
    });
    it("unknown device and unknown port of the device", () => {
      const doc = ipamDoc();
      net0(doc).addresses = [
        { id: "a1", address: "10.0.0.1", deviceId: "nope" },
        { id: "a2", address: "10.0.0.2", deviceId: "sw", portId: "e1" }, // e1 belongs to host
      ];
      const ps = only(doc, "SEM002");
      expect(ps.map((p) => p.path)).toEqual([
        "/networks/0/addresses/0/deviceId",
        "/networks/0/addresses/1/portId",
      ]);
      expect(ps[1]?.entityIds).toEqual(["net", "a2", "sw", "e1"]);
    });
  });

  describe("SEM109 outside network", () => {
    it("address outside the CIDR", () => {
      const doc = ipamDoc();
      net0(doc).addresses?.push({ id: "a4", address: "10.0.1.1" });
      const ps = only(doc, "SEM109");
      expect(ps).toHaveLength(1);
      expect(ps[0]?.path).toBe("/networks/0/addresses/3/address");
      expect(ps[0]?.entityIds).toEqual(["net", "a4"]);
    });
    it("IPv6 address outside the CIDR, or family without CIDR", () => {
      const doc = ipamDoc();
      net0(doc).addresses?.push({ id: "a4", address: "fd00:11::1" });
      expect(only(doc, "SEM109")).toHaveLength(1);
      delete net0(doc).ipv6Cidr;
      expect(only(doc, "SEM109").map((p) => p.path)).toEqual([
        "/networks/0/addresses/1/address",
        "/networks/0/addresses/3/address",
      ]);
    });
    it("unparsable address (schema-shaped but invalid)", () => {
      const doc = ipamDoc();
      net0(doc).addresses?.push({ id: "a4", address: "999.1.1.1" });
      expect(only(doc, "SEM109")).toHaveLength(1);
    });
    it("range bounds outside, reversed, mixed families", () => {
      const doc = ipamDoc();
      net0(doc).ranges = [
        { id: "r1", start: "10.0.0.10", end: "10.0.1.20", purpose: "static" },
        { id: "r2", start: "10.0.0.50", end: "10.0.0.40", purpose: "static" },
        { id: "r3", start: "10.0.0.60", end: "fd00:10::60", purpose: "static" },
      ];
      const ps = only(doc, "SEM109");
      expect(ps.map((p) => p.path)).toEqual([
        "/networks/0/ranges/0/end",
        "/networks/0/ranges/1/end",
        "/networks/0/ranges/2/end",
      ]);
    });
    it("overlapping ranges, adjacent ranges are fine", () => {
      const doc = ipamDoc();
      net0(doc).ranges = [
        { id: "r1", start: "10.0.0.10", end: "10.0.0.20", purpose: "static" },
        { id: "r2", start: "10.0.0.20", end: "10.0.0.30", purpose: "reserved" },
        { id: "r3", start: "10.0.0.31", end: "10.0.0.40", purpose: "reserved" },
      ];
      const ps = only(doc, "SEM109");
      expect(ps).toHaveLength(1);
      expect(ps[0]?.path).toBe("/networks/0/ranges/1");
      expect(ps[0]?.entityIds).toEqual(["net", "r1", "r2"]);
    });
  });

  describe("SEM110 conflicts", () => {
    it("same address documented twice (IPv6 spelled differently)", () => {
      const doc = ipamDoc();
      net0(doc).addresses?.push({ id: "a4", address: "fd00:0010:0:0:0:0:0:2" });
      const ps = only(doc, "SEM110");
      expect(ps).toHaveLength(1);
      expect(ps[0]?.path).toBe("/networks/0/addresses/3/address");
      expect(ps[0]?.entityIds).toContain("net");
    });
    it("same address in two networks", () => {
      const doc = ipamDoc();
      doc.networks.push({
        id: "n2",
        name: "n2",
        ipv4Cidr: "10.0.0.0/24",
        addresses: [{ id: "b1", address: "10.0.0.1" }],
      });
      const ps = only(doc, "SEM110");
      expect(ps).toHaveLength(1);
      expect(ps[0]?.path).toBe("/networks/1/addresses/0/address");
      expect(ps[0]?.entityIds).toEqual(["net", "a1", "sw", "n2", "b1"]);
    });
    it("address equals the management address of another device", () => {
      const doc = ipamDoc();
      dv(doc, "host").mgmt = { ipv4: "10.0.0.1" };
      const ps = only(doc, "SEM110");
      expect(ps).toHaveLength(1);
      expect(ps[0]?.path).toBe("/networks/0/addresses/0/address");
      expect(ps[0]?.entityIds).toEqual(["net", "a1", "sw", "host"]);
      // same device owns both: fine
      dv(doc, "host").mgmt = undefined;
      dv(doc, "sw").mgmt = { ipv4: "10.0.0.1" };
      expect(validateSemantics(doc)).toEqual([]);
    });
    it("non-dhcp address inside a dhcp range", () => {
      const doc = ipamDoc();
      net0(doc).addresses?.push({ id: "a4", address: "10.0.0.120", status: "active" });
      const ps = only(doc, "SEM110");
      expect(ps).toHaveLength(1);
      expect(ps[0]?.path).toBe("/networks/0/addresses/3/address");
      expect(ps[0]?.entityIds).toEqual(["net", "a4", "r1"]);
      // inside a static range it is fine
      const r = net0(doc).ranges?.[0];
      if (r) r.purpose = "static";
      expect(validateSemantics(doc)).toEqual([]);
    });
  });
});

// --- SEM201 ------------------------------------------------------------------------------------

describe("SEM201 isolated and unplaced devices", () => {
  it("isolated device", () => {
    const doc = base();
    addDevices(doc, dev("lonely", [port("x")]));
    const ps = only(doc, "SEM201");
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ severity: "info", path: "/devices/2", entityIds: ["lonely"] });
  });
  it("device connected only by a logical link or hosting is not isolated", () => {
    const doc = base();
    addDevices(doc, dev("cloud", [], { category: "cloud-service" }));
    doc.logicalLinks.push({
      id: "ll",
      kind: "vpn",
      endpoints: [{ deviceId: "sw" }, { deviceId: "cloud" }],
    });
    addDevices(doc, dev("vm", [], { hostId: "host" }));
    expect(validateSemantics(doc)).toEqual([]);
  });
  it("device that only hosts others is not isolated", () => {
    const doc = base();
    addDevices(doc, dev("hv", [], { category: "hypervisor" }), dev("vm", [], { hostId: "hv" }));
    expect(validateSemantics(doc)).toEqual([]);
  });
  it("device missing from every view, but hosted devices are exempt", () => {
    const doc = base();
    doc.devices.push(dev("floating", [port("x")]));
    linkUp(doc, "l2", ["sw", "p2"], ["floating", "x"]);
    const ps = only(doc, "SEM201");
    expect(ps).toHaveLength(1);
    expect(ps[0]?.message).toContain("view");
    // placed in a second view counts
    doc.views.push({ id: "v2", name: "Two", nodes: [{ ref: "floating", x: 0, y: 0 }] });
    expect(validateSemantics(doc)).toEqual([]);
    // hosted device without a node is fine
    doc.devices.push(dev("guest", [], { hostId: "host" }));
    expect(validateSemantics(doc)).toEqual([]);
  });
});

// --- general -----------------------------------------------------------------------------------

describe("validateSemantics output", () => {
  it("is sorted by code then path and deterministic", () => {
    const doc = base();
    dv(doc, "sw").portGroups[0]?.portIds.pop(); // SEM005
    addDevices(doc, dev("lonely", [port("x")])); // SEM201
    linkUp(doc, "l2", ["sw", "p2"], ["sw", "p2"]); // SEM006
    const a = validateSemantics(doc);
    expect(a).toEqual(validateSemantics(clone(doc)));
    const keys = a.map((p) => `${p.code} ${p.path}`);
    expect(keys).toEqual([...keys].sort());
    expect(codesOf(a)).toEqual(["SEM005", "SEM006", "SEM201"]);
  });
  it("SEMANTIC_RULES covers every emitted code with matching severity", () => {
    const codes = SEMANTIC_RULES.map((r) => r.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toEqual([
      "SEM001",
      "SEM002",
      "SEM003",
      "SEM004",
      "SEM005",
      "SEM006",
      "SEM101",
      "SEM102",
      "SEM103",
      "SEM104",
      "SEM105",
      "SEM106",
      "SEM109",
      "SEM110",
      "SEM201",
    ]);
    for (const r of SEMANTIC_RULES) {
      expect(r.title.length).toBeGreaterThan(0);
      expect(r.description.length).toBeGreaterThan(0);
      expect(r.severity).toBe(
        r.code.startsWith("SEM0") ? "error" : r.code.startsWith("SEM1") ? "warning" : "info",
      );
    }
  });
});

// --- examples ----------------------------------------------------------------------------------

function loadExample(name: string): NetstackDocument {
  const json = JSON.parse(
    readFileSync(new URL(`../examples/${name}.netstack.json`, import.meta.url), "utf8"),
  );
  const r = validateSchema(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return json as NetstackDocument;
}

describe.each(["home", "homelab", "campus"])("example %s", (name) => {
  it("has no error-severity problems", () => {
    const ps = validateSemantics(loadExample(name));
    expect(ps.filter((p) => p.severity === "error")).toEqual([]);
    // The examples are meant to be clean; update this if a warning is added on purpose.
    expect(ps).toEqual([]);
  });
});

describe("campus performance and shape", () => {
  const doc = loadExample("campus");
  it("validates in well under 500 ms", () => {
    validateSemantics(doc); // warm up
    const t = performance.now();
    validateSemantics(doc);
    expect(performance.now() - t).toBeLessThan(500);
  });
  it("is large and uses the expected features", () => {
    expect(doc.devices.length).toBeGreaterThanOrEqual(350);
    expect(doc.logicalLinks.map((l) => l.kind).sort()).toEqual(["ha", "lag", "stack"]);
    expect(doc.views[0]?.nodes.some((n) => n.parentRef)).toBe(true);
  });
});

// --- robustness --------------------------------------------------------------------------------

describe("broken references never throw", () => {
  const REF_KEYS = new Set([
    "hostId",
    "groupId",
    "networkId",
    "parentId",
    "gatewayDeviceId",
    "deviceId",
    "portId",
    "ref",
    "parentRef",
    "untaggedNetworkId",
    "parentPortId",
  ]);
  const REF_ARRAYS = new Set(["memberLinkIds", "taggedNetworkIds", "portIds"]);

  function mulberry(seed: number) {
    let s = seed;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  type Setter = (v: string) => void;
  function collect(node: unknown, out: { get: () => string; set: Setter }[]) {
    if (Array.isArray(node)) {
      for (const x of node) collect(x, out);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const obj = node as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      if (REF_KEYS.has(k) && typeof v === "string") {
        out.push({ get: () => obj[k] as string, set: (n) => (obj[k] = n) });
      } else if (REF_ARRAYS.has(k) && Array.isArray(v)) {
        v.forEach((_, i) => {
          out.push({ get: () => v[i] as string, set: (n) => (v[i] = n) });
        });
      } else {
        collect(v, out);
      }
    }
  }

  it.each(["homelab", "home"])("%s: 200 random corruptions", (name) => {
    const original = loadExample(name);
    const rnd = mulberry(42);
    for (let iter = 0; iter < 200; iter++) {
      const doc = clone(original);
      const refs: { get: () => string; set: Setter }[] = [];
      collect(doc, refs);
      const pool = refs.map((r) => r.get());
      const n = 1 + Math.floor(rnd() * 8);
      for (let k = 0; k < n; k++) {
        const r = refs[Math.floor(rnd() * refs.length)];
        // Half the time point at a nonexistent id, half at some other existing id (cycles, wrong kinds).
        r?.set(
          rnd() < 0.5 ? `missing-${iter}-${k}` : (pool[Math.floor(rnd() * pool.length)] as string),
        );
      }
      expect(() => validateSemantics(doc), `iteration ${iter}`).not.toThrow();
    }
  });
});
