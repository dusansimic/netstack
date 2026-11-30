import { createDevice, createDocument, createLink, createPort } from "@netstack/format";
import { describe, expect, it } from "vitest";
import { searchDocument } from "./search";

function sample() {
  const doc = createDocument("S");
  const core = createDevice({ name: "core-sw", category: "switch-l3" });
  core.hostname = "core.lan";
  core.mgmt = { ipv4: "10.0.0.2" };
  core.tags = ["rack-a"];
  core.ports = [
    { ...createPort({ name: "SFP+1", connector: "sfp+" }), label: "uplink" },
    createPort({ name: "1", connector: "rj45" }),
  ];
  const ap = createDevice({ name: "ap-lobby", category: "access-point" });
  ap.mgmt = { ipv4: "10.0.1.20" };
  ap.ports = [createPort({ name: "eth0", connector: "rj45" })];
  const nas = createDevice({ name: "nas", category: "nas" });
  nas.model = "DS920+";
  doc.devices.push(core, ap, nas);
  return { doc, core, ap, nas };
}

describe("searchDocument", () => {
  it("returns nothing for an empty or blank query", () => {
    const { doc } = sample();
    expect(searchDocument(doc, "")).toEqual([]);
    expect(searchDocument(doc, "   ")).toEqual([]);
  });

  it("matches device names case-insensitively", () => {
    const { doc, core } = sample();
    const hits = searchDocument(doc, "CORE");
    expect(hits[0]).toMatchObject({ deviceId: core.id, label: "core-sw" });
    expect(hits[0]?.portId).toBeUndefined();
  });

  it("matches management IPs, hostnames, tags, models", () => {
    const { doc, core, ap, nas } = sample();
    expect(searchDocument(doc, "10.0.1.2")[0]).toMatchObject({
      deviceId: ap.id,
      detail: "ipv4 10.0.1.20",
    });
    expect(searchDocument(doc, "core.lan")[0]?.deviceId).toBe(core.id);
    expect(searchDocument(doc, "rack-a")[0]).toMatchObject({
      deviceId: core.id,
      detail: "tag rack-a",
    });
    expect(searchDocument(doc, "ds920")[0]?.deviceId).toBe(nas.id);
  });

  it("matches ports by name and label, labelled device:port", () => {
    const { doc, core } = sample();
    const byLabel = searchDocument(doc, "uplink");
    expect(byLabel).toHaveLength(1);
    expect(byLabel[0]).toMatchObject({
      deviceId: core.id,
      label: "core-sw:SFP+1",
      detail: "port label uplink",
    });
    expect(byLabel[0]?.portId).toBeTruthy();
    expect(searchDocument(doc, "eth0")[0]?.label).toBe("ap-lobby:eth0");
  });

  it("ranks name matches before other fields, prefixes first, devices before ports", () => {
    const { doc, core } = sample();
    doc.devices.push(createDevice({ name: "zzz", category: "generic", model: "core-x" }));
    doc.devices.push(createDevice({ name: "xcore", category: "generic" }));
    const labels = searchDocument(doc, "core").map((h) => h.label);
    // name prefix, then name substring, then other fields
    expect(labels.slice(0, 3)).toEqual(["core-sw", "xcore", "zzz"]);
    expect(searchDocument(doc, "sw")[0]?.deviceId).toBe(core.id);
    const mixed = searchDocument(doc, "1");
    const firstPort = mixed.findIndex((h) => h.portId);
    const lastDevice = mixed.map((h) => !h.portId).lastIndexOf(true);
    expect(lastDevice).toBeLessThan(firstPort);
  });

  it("caps the result list", () => {
    const doc = createDocument("big");
    for (let i = 0; i < 50; i++)
      doc.devices.push(createDevice({ name: `dev-${i}`, category: "generic" }));
    expect(searchDocument(doc, "dev")).toHaveLength(20);
  });
});

describe("searchDocument: networks, addresses, cables, groups", () => {
  function ipam() {
    const { doc, core, ap } = sample();
    doc.networks = [
      { id: "n-lan", name: "lan", vlanId: 20, ipv4Cidr: "10.0.20.0/24", ipv6Cidr: "fd00:20::/64" },
      {
        id: "n-iot",
        name: "iot",
        vlanId: 130,
        addresses: [
          { id: "a-gw", address: "10.0.130.1", deviceId: core.id, dnsName: "gw.iot" },
          { id: "a-free", address: "10.0.130.77", dnsName: "printer.iot" },
        ],
      },
    ];
    doc.groups.push({ id: "g-hq", kind: "site", name: "HQ Campus" });
    const link = createLink({
      a: { deviceId: core.id, portId: core.ports[1]?.id ?? "" },
      b: { deviceId: ap.id, portId: ap.ports[0]?.id ?? "" },
      cable: { medium: "copper", label: "C-0042" },
    });
    doc.links.push(link);
    return { doc, core, link };
  }

  it("finds networks by name, VLAN id, 'vlan N' and CIDR", () => {
    const { doc } = ipam();
    expect(searchDocument(doc, "lan")[0]).toMatchObject({ kind: "network", networkId: "n-lan" });
    expect(searchDocument(doc, "vlan 20")[0]).toMatchObject({
      kind: "network",
      networkId: "n-lan",
    });
    expect(searchDocument(doc, "130")[0]).toMatchObject({ kind: "network", networkId: "n-iot" });
    expect(searchDocument(doc, "fd00:20")[0]).toMatchObject({
      kind: "network",
      detail: "ipv6 fd00:20::/64",
    });
    expect(searchDocument(doc, "10.0.20.0/")[0]).toMatchObject({ kind: "network" });
  });

  it("finds IPAM addresses and keeps the device assignment", () => {
    const { doc, core } = ipam();
    const hits = searchDocument(doc, "10.0.130.");
    expect(hits.map((h) => h.kind)).toEqual(["address", "address"]);
    expect(hits[0]).toMatchObject({ addressId: "a-gw", deviceId: core.id, networkId: "n-iot" });
    expect(hits[1]).toMatchObject({ addressId: "a-free", networkId: "n-iot" });
    expect(hits[1]?.deviceId).toBeUndefined();
    expect(searchDocument(doc, "printer.iot")[0]).toMatchObject({
      kind: "address",
      addressId: "a-free",
    });
  });

  it("finds cables by label and groups by name", () => {
    const { doc, link } = ipam();
    expect(searchDocument(doc, "c-0042")[0]).toMatchObject({
      kind: "cable",
      linkId: link.id,
      label: "C-0042",
    });
    expect(searchDocument(doc, "campus")[0]).toMatchObject({ kind: "group", groupId: "g-hq" });
  });

  it("keeps ranking: names before other fields, devices before ports", () => {
    const { doc } = ipam();
    const hits = searchDocument(doc, "1");
    const scores = hits.map((h) => h.score);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
    const isPort = hits.map((h) => h.kind === "device" && h.portId !== undefined);
    expect(isPort.includes(true)).toBe(true);
    expect(isPort.lastIndexOf(false)).toBeLessThan(isPort.indexOf(true));
  });

  it("still works on a bare { devices } document", () => {
    const { doc } = sample();
    expect(searchDocument({ devices: doc.devices }, "nas")[0]).toMatchObject({ kind: "device" });
  });
});
