import { createDevice, createDocument, createLink, createPort, newId } from "@netstack/format";
import { describe, expect, it } from "vitest";
import {
  buildTables,
  compareCells,
  filterRows,
  formatSpeed,
  nextSort,
  rackPosition,
  sortRows,
  type TableDef,
  type TableRow,
  viewRows,
} from "./model";

function sample() {
  const doc = createDocument("Sample");
  const site = { id: newId(), kind: "site" as const, name: "HQ" };
  const room = { id: newId(), kind: "room" as const, name: "Server room", parentId: site.id };
  const rack = { id: newId(), kind: "rack" as const, name: "R1", parentId: room.id, heightU: 42 };
  doc.groups.push(site, room, rack);
  const net = { id: newId(), name: "lan", vlanId: 20 };
  const mgmt = { id: newId(), name: "mgmt" };
  doc.networks = [net, mgmt];

  const sw = createDevice({ name: "core-sw", category: "switch-l3" });
  sw.vendor = "Acme";
  sw.hostname = "core.lan";
  sw.mgmt = { ipv4: "10.0.0.2", ipv6: "fd00::2" };
  sw.serial = "SN1";
  sw.tags = ["core", "rack-a"];
  sw.rack = { groupId: rack.id, uStart: 12, uHeight: 2, face: "front" };
  const p1 = {
    ...createPort({ name: "1", connector: "rj45" }),
    speedsMbps: [100, 1000, 2500],
    poe: { role: "pse" as const, standard: "802.3at" as const, budgetW: 30 },
    vlan: { untaggedNetworkId: net.id, taggedNetworkIds: [mgmt.id, net.id] },
  };
  const p10 = createPort({ name: "10", connector: "rj45" });
  const p2 = { ...createPort({ name: "2", connector: "rj45" }), enabled: false };
  sw.ports = [p10, p2, p1];

  const vm = createDevice({ name: "vm1", category: "vm" });
  vm.virtual = true;
  vm.hostId = sw.id;
  const ap = createDevice({ name: "ap", category: "access-point" });
  ap.ports = [{ ...createPort({ name: "eth0", connector: "rj45" }) }];
  doc.devices.push(sw, vm, ap);

  const link = createLink({
    a: { deviceId: sw.id, portId: p1.id },
    b: { deviceId: ap.id, portId: ap.ports[0]?.id ?? "" },
    cable: { medium: "copper", category: "cat6", lengthM: 12.5, label: "C-1" },
    negotiatedSpeedMbps: 1000,
  });
  doc.links.push(link);
  return { doc, sw, vm, ap, link, p1, net };
}

const table = (doc: ReturnType<typeof sample>["doc"], id: string): TableDef => {
  const t = buildTables(doc).find((x) => x.id === id);
  if (!t) throw new Error(`no table ${id}`);
  return t;
};
const col = (t: TableDef, id: string) => {
  const c = t.columns.find((x) => x.id === id);
  if (!c) throw new Error(`no column ${id}`);
  return c;
};
const texts = (t: TableDef, id: string, rows: readonly TableRow[] = t.rows) =>
  rows.map((r) => col(t, id).text(r));

describe("buildTables", () => {
  it("is memoized per document object", () => {
    const { doc } = sample();
    expect(buildTables(doc)).toBe(buildTables(doc));
    expect(buildTables({ ...doc })).not.toBe(buildTables(doc));
  });

  it("has all tabs with unique column ids", () => {
    const { doc } = sample();
    const tables = buildTables(doc);
    expect(tables.map((t) => t.id)).toEqual([
      "devices",
      "cables",
      "ports",
      "networks",
      "addresses",
    ]);
    for (const t of tables) {
      expect(new Set(t.columns.map((c) => c.id)).size).toBe(t.columns.length);
      expect(new Set(t.rows.map((r) => r.key)).size).toBe(t.rows.length);
    }
  });

  it("builds device rows", () => {
    const { doc, sw } = sample();
    const t = table(doc, "devices");
    const row = t.rows.find((r) => r.key === sw.id);
    expect(row).toBeDefined();
    if (!row) return;
    const text = (id: string) => col(t, id).text(row);
    expect(text("name")).toBe("core-sw");
    expect(text("mgmtIpv4")).toBe("10.0.0.2");
    expect(text("mgmtIpv6")).toBe("fd00::2");
    expect(text("location")).toBe("HQ / Server room / R1");
    expect(text("rack")).toBe("U12–U13 front");
    expect(col(t, "ports").value(row)).toBe(3);
    expect(col(t, "linkedPorts").value(row)).toBe(1);
    expect(text("tags")).toBe("core, rack-a");
    expect(row.entity).toEqual({ deviceIds: [sw.id] });
  });

  it("shows host name and the host's location for hosted devices", () => {
    const { doc, vm } = sample();
    const t = table(doc, "devices");
    const row = t.rows.find((r) => r.key === vm.id);
    expect(row && col(t, "host").text(row)).toBe("core-sw");
    expect(row && col(t, "location").text(row)).toBe("HQ / Server room / R1");
  });

  it("builds the cable schedule", () => {
    const { doc, link } = sample();
    const t = table(doc, "cables");
    expect(t.rows).toHaveLength(1);
    const row = t.rows[0];
    if (!row) throw new Error("no row");
    expect(row.entity).toEqual({ linkIds: [link.id] });
    expect(t.columns.map((c) => c.header)).toEqual(
      expect.arrayContaining(["A device", "A port", "B device", "B port", "Medium", "Category"]),
    );
    const text = (id: string) => col(t, id).text(row);
    expect(text("aDevice")).toBe("core-sw");
    expect(text("aPort")).toBe("1");
    expect(text("bDevice")).toBe("ap");
    expect(text("bPort")).toBe("eth0");
    expect(text("medium")).toBe("copper");
    expect(col(t, "lengthM").value(row)).toBe(12.5);
    expect(col(t, "speedMbps").value(row)).toBe(1000);
    expect(text("label")).toBe("C-1");
  });

  it("builds port rows with links, PoE, speeds and VLANs", () => {
    const { doc, sw, p1 } = sample();
    const t = table(doc, "ports");
    expect(t.rows).toHaveLength(4);
    const row = t.rows.find((r) => r.key === `${sw.id}:${p1.id}`);
    if (!row) throw new Error("no row");
    const text = (id: string) => col(t, id).text(row);
    expect(text("device")).toBe("core-sw");
    expect(text("speeds")).toBe("100M, 1G, 2.5G");
    expect(text("poe")).toBe("PSE 802.3at 30 W");
    expect(text("linkedTo")).toBe("ap:eth0");
    expect(text("untagged")).toBe("lan (20)");
    expect(text("tagged")).toBe("mgmt, lan (20)");
    expect(text("enabled")).toBe("yes");
    const disabled = t.rows.find((r) => col(t, "port").text(r) === "2");
    expect(disabled && col(t, "enabled").text(disabled)).toBe("no");
    const far = t.rows.find((r) => col(t, "device").text(r) === "ap");
    expect(far && col(t, "linkedTo").text(far)).toBe("core-sw:1");
  });
});

describe("networks and IP addresses tables", () => {
  function withIpam() {
    const s = sample();
    const lan = s.doc.networks[0];
    const mgmt = s.doc.networks[1];
    if (!lan || !mgmt) throw new Error("sample networks missing");
    lan.ipv4Cidr = "10.0.20.0/24";
    lan.ipv6Cidr = "fd00:20::/64";
    lan.gatewayDeviceId = s.sw.id;
    lan.color = "#38bdf8";
    lan.addresses = [
      { id: "a1", address: "10.0.20.10", deviceId: s.sw.id, portId: s.p1.id, dnsName: "sw.lan" },
      { id: "a2", address: "10.0.20.2", status: "reserved" },
    ];
    lan.ranges = [{ id: "r1", start: "10.0.20.100", end: "10.0.20.199", purpose: "dhcp" }];
    return { ...s, lan, mgmt };
  }

  it("builds network rows with counts and utilization", () => {
    const { doc, lan, mgmt } = withIpam();
    const t = table(doc, "networks");
    expect(t.rows.map((r) => r.key)).toEqual([lan.id, mgmt.id]);
    const row = t.rows[0];
    if (!row) throw new Error("no row");
    const text = (id: string) => col(t, id).text(row);
    expect(text("name")).toBe("lan");
    expect(text("vlanId")).toBe("20");
    expect(text("gateway")).toBe("core-sw");
    expect(text("addresses")).toBe("2");
    expect(text("ranges")).toBe("1");
    expect(text("utilization")).toBe("102 / 254 (40%)");
    expect(text("untaggedPorts")).toBe("1");
    expect(text("taggedPorts")).toBe("1");
    expect(row.entity).toEqual({ networkIds: [lan.id] });
    const bare = t.rows[1];
    expect(bare && col(t, "utilization").text(bare)).toBe("");
    expect(bare && col(t, "taggedPorts").text(bare)).toBe("1");
  });

  it("lists addresses and ranges as rows, assigned ones select their device", () => {
    const { doc, sw, lan } = withIpam();
    const t = table(doc, "addresses");
    expect(t.rows.map((r) => col(t, "type").text(r))).toEqual(["address", "address", "range"]);
    const assigned = t.rows[0];
    const free = t.rows[1];
    const range = t.rows[2];
    if (!assigned || !free || !range) throw new Error("rows missing");
    expect(col(t, "device").text(assigned)).toBe("core-sw");
    expect(col(t, "port").text(assigned)).toBe("1");
    expect(col(t, "network").text(assigned)).toBe("lan");
    expect(col(t, "vlan").text(assigned)).toBe("20");
    expect(assigned.entity).toEqual({ deviceIds: [sw.id] });
    expect(free.entity).toEqual({ networkIds: [lan.id] });
    expect(col(t, "status").text(free)).toBe("reserved");
    expect(col(t, "end").text(range)).toBe("10.0.20.199");
    expect(col(t, "size").value(range)).toBe(100);
    expect(col(t, "status").text(range)).toBe("dhcp");
  });

  it("sorts addresses naturally", () => {
    const { doc } = withIpam();
    const t = table(doc, "addresses");
    const sorted = viewRows(t, "", { columnId: "address", direction: "asc" });
    expect(sorted.map((r) => col(t, "address").text(r))).toEqual([
      "10.0.20.2",
      "10.0.20.10",
      "10.0.20.100",
    ]);
  });
});

describe("helpers", () => {
  it("formats speeds and rack positions", () => {
    expect(formatSpeed(10)).toBe("10M");
    expect(formatSpeed(1000)).toBe("1G");
    expect(formatSpeed(25000)).toBe("25G");
    expect(rackPosition(undefined)).toBe("");
    expect(rackPosition({ groupId: "g", uStart: 5, uHeight: 1, face: "rear" })).toBe("U5 rear");
  });
});

describe("sorting", () => {
  it("compares numbers numerically and text naturally", () => {
    expect(compareCells(2, 10)).toBeLessThan(0);
    expect(compareCells("port 2", "port 10")).toBeLessThan(0);
    expect(compareCells("A", "a")).toBe(0);
  });

  it("sorts ports naturally, desc reverses, empty cells stay last", () => {
    const { doc } = sample();
    const t = table(doc, "ports");
    const asc = sortRows(t.rows, t.columns, { columnId: "port", direction: "asc" });
    expect(texts(t, "port", asc)).toEqual(["1", "2", "10", "eth0"]);
    const desc = sortRows(t.rows, t.columns, { columnId: "port", direction: "desc" });
    expect(texts(t, "port", desc)).toEqual(["eth0", "10", "2", "1"]);
    const byLabel = sortRows(t.rows, t.columns, { columnId: "poe", direction: "desc" });
    expect(texts(t, "poe", byLabel)[0]).toBe("PSE 802.3at 30 W");
    expect(texts(t, "poe", byLabel).slice(1)).toEqual(["", "", ""]);
  });

  it("sorts numeric columns numerically and is stable", () => {
    const rows: TableRow[] = [3, 12, 12, 1].map((n, i) => ({
      key: String(i),
      entity: {},
      cells: { n },
    }));
    const columns = [{ id: "n", header: "n", value: (r: TableRow) => r.cells.n, text: () => "" }];
    const sorted = sortRows(rows, columns, { columnId: "n", direction: "asc" });
    expect(sorted.map((r) => r.key)).toEqual(["3", "0", "1", "2"]);
    expect(sortRows(rows, columns, null).map((r) => r.key)).toEqual(["0", "1", "2", "3"]);
  });

  it("cycles asc -> desc -> none", () => {
    const a = nextSort(null, "x");
    expect(a).toEqual({ columnId: "x", direction: "asc" });
    const b = nextSort(a, "x");
    expect(b).toEqual({ columnId: "x", direction: "desc" });
    expect(nextSort(b, "x")).toBeNull();
    expect(nextSort(b, "y")).toEqual({ columnId: "y", direction: "asc" });
  });
});

describe("filtering", () => {
  it("matches case-insensitively across visible text", () => {
    const { doc } = sample();
    const t = table(doc, "devices");
    expect(filterRows(t.rows, t.columns, "ACME")).toHaveLength(1);
    expect(filterRows(t.rows, t.columns, "server room")).toHaveLength(2);
    expect(filterRows(t.rows, t.columns, "  ")).toHaveLength(3);
    expect(filterRows(t.rows, t.columns, "zzz")).toHaveLength(0);
  });

  it("filters before sorting", () => {
    const { doc } = sample();
    const t = table(doc, "ports");
    const rows = viewRows(t, "rj45", { columnId: "port", direction: "desc" });
    expect(texts(t, "port", rows)).toEqual(["eth0", "10", "2", "1"]);
  });
});
