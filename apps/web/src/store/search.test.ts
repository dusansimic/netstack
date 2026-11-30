import { createDevice, createDocument, createPort } from "@netstack/format";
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
