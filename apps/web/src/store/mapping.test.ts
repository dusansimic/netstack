import { readFileSync } from "node:fs";
import { genericTemplates, getTemplate, instantiateTemplate } from "@netstack/catalog";
import {
  createDocument,
  type DeviceType,
  type NetstackDocument,
  parseDocument,
  validateSemantics,
} from "@netstack/format";
import { describe, expect, it } from "vitest";
import { cableColor, inferCable, linkSpeedMbps, strokeWidthForSpeed } from "@/canvas/cable-style";
import { layoutFaceplate, SLOT } from "@/canvas/faceplate";
import { addDevice, connectPorts } from "./doc-ops";
import {
  DEVICE_Z,
  type DeviceFlowNode,
  docToEdges,
  docToNodes,
  type GroupFlowNode,
  indexDocument,
  mergeNodes,
} from "./mapping";

const examples = new URL("../../../../packages/format/examples/", import.meta.url);
const load = (name: string): NetstackDocument => {
  const r = parseDocument(readFileSync(new URL(`${name}.netstack.json`, examples), "utf8"));
  if (!r.doc) throw new Error(`cannot parse ${name}`);
  return r.doc;
};
const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;

function twoDeviceDoc() {
  const doc = createDocument("t");
  const sw = instantiateTemplate(tpl("switch"));
  const rt = instantiateTemplate(tpl("router"));
  addDevice(doc, sw, { x: 0, y: 0 });
  addDevice(doc, rt, { x: 300, y: 0 }, { display: "compact" });
  const port = (d: typeof sw, name: string) => ({
    deviceId: d.id,
    portId: d.ports.find((p) => p.name === name)?.id ?? "",
  });
  return { doc, sw, rt, port };
}

describe("docToNodes", () => {
  it("stacks devices above the cables, which are above groups", () => {
    const { doc } = twoDeviceDoc();
    doc.groups.push({ id: "g", kind: "rack", name: "Rack" });
    doc.views[0].nodes.push({ ref: "g", x: 0, y: 0, width: 100, height: 100 });
    const nodes = docToNodes(doc);
    for (const n of nodes) {
      if (n.type === "device") expect(n.zIndex).toBe(DEVICE_Z);
      else expect(n.zIndex).toBeLessThan(0); // groups are behind cables (1)
    }
    expect(DEVICE_Z).toBeGreaterThan(1); // React Flow draws edges at 1
  });

  it("maps view nodes to device nodes with position and display", () => {
    const { doc, sw, rt } = twoDeviceDoc();
    const nodes = docToNodes(doc);
    expect(nodes.map((n) => n.id)).toEqual([sw.id, rt.id]);
    const n0 = nodes[0] as DeviceFlowNode;
    expect(n0).toMatchObject({ type: "device", position: { x: 0, y: 0 } });
    expect(n0.data.display).toBe("faceplate");
    expect(n0.data.device).toBe(doc.devices[0]);
    expect((nodes[1] as DeviceFlowNode).data.display).toBe("compact");
  });

  it("faceplate nodes list a handle placement for every port", () => {
    const { doc, sw } = twoDeviceDoc();
    const [n] = docToNodes(doc) as DeviceFlowNode[];
    expect(n?.data.faceplate.ports.map((p) => p.portId).sort()).toEqual(
      sw.ports.map((p) => p.id).sort(),
    );
  });

  it("compact nodes only expose linked ports", () => {
    const { doc, rt, port } = twoDeviceDoc();
    connectPorts(
      doc,
      port(rt, "LAN2"),
      { deviceId: doc.devices[0]?.id ?? "", portId: doc.devices[0]?.ports[0]?.id ?? "" },
      undefined,
      "L",
    );
    const nodes = docToNodes(doc) as DeviceFlowNode[];
    const compact = nodes[1];
    expect(compact?.data.faceplate.ports.map((p) => p.portId)).toEqual([port(rt, "LAN2").portId]);
    expect(Object.keys(compact?.data.linked ?? {})).toEqual([port(rt, "LAN2").portId]);
    // switch (faceplate) still lists all ports
    expect(nodes[0]?.data.faceplate.ports).toHaveLength(8);
  });

  it("compact node without links has no handles; icon behaves like compact", () => {
    const { doc } = twoDeviceDoc();
    const first = doc.views[0].nodes[0];
    if (first) first.display = "icon";
    const nodes = docToNodes(doc) as DeviceFlowNode[];
    expect(nodes[0]?.data.faceplate.ports).toEqual([]);
    expect(nodes[1]?.data.faceplate.ports).toEqual([]);
  });

  it("maps parentRef, explicit sizes and group nodes (homelab)", () => {
    const doc = load("homelab");
    const nodes = docToNodes(doc);
    expect(nodes).toHaveLength(doc.views[0].nodes.length);
    const rack = nodes.find((n) => n.id === "rack-a") as GroupFlowNode;
    expect(rack.type).toBe("group");
    expect(rack.zIndex).toBeLessThan(0); // groups sit behind cables and devices
    expect(rack).toMatchObject({ width: 700, height: 900 });
    const gw = nodes.find((n) => n.id === "gw") as DeviceFlowNode;
    expect(gw.parentId).toBe("rack-a");
    expect(gw.extent).toBeUndefined();
    const guest = nodes.find((n) => n.id === "vm-ha") as DeviceFlowNode;
    expect(guest).toMatchObject({
      parentId: "pve01",
      position: { x: 20, y: 100 },
    });
    expect(guest.extent).toBeUndefined(); // guests can be dragged out of their host
    const host = nodes.find((n) => n.id === "pve01") as DeviceFlowNode;
    expect(host).toMatchObject({ width: 640, height: 200 });
    expect(host.data.sized).toBe(true);
  });

  it("can omit group nodes (children lose their group parent)", () => {
    const nodes = docToNodes(load("homelab"), undefined, { includeGroups: false });
    expect(nodes.some((n) => n.type === "group")).toBe(false);
    expect(nodes.find((n) => n.id === "gw")?.parentId).toBeUndefined();
  });

  it("honours defaultDisplay and a specific view id", () => {
    const { doc } = twoDeviceDoc();
    delete doc.views[0].nodes[0]?.display;
    const nodes = docToNodes(doc, "main", { defaultDisplay: "icon" }) as DeviceFlowNode[];
    expect(nodes[0]?.data.display).toBe("icon");
    expect(nodes[1]?.data.display).toBe("compact"); // explicit display wins
  });

  it("skips view nodes whose entity does not exist", () => {
    const { doc } = twoDeviceDoc();
    doc.views[0].nodes.push({ ref: "ghost", x: 0, y: 0 });
    expect(docToNodes(doc)).toHaveLength(2);
  });

  it("devices without ports still render", () => {
    const doc = createDocument("t");
    const box = instantiateTemplate(tpl("generic-box"));
    addDevice(doc, box, { x: 0, y: 0 });
    const [n] = docToNodes(doc) as DeviceFlowNode[];
    expect(n?.data.faceplate.ports).toEqual([]);
    expect(n?.data.faceplate.width).toBeGreaterThan(0);
  });
});

describe("docToEdges", () => {
  it("maps links to cable edges with handles, color, width and label", () => {
    const { doc, sw, rt, port } = twoDeviceDoc();
    const res = connectPorts(doc, port(rt, "LAN1"), port(sw, "1"), undefined, "link-1");
    expect(res.ok).toBe(true);
    const link = doc.links[0];
    if (link) link.cable = { medium: "copper", category: "cat6", lengthM: 2 };
    const edges = docToEdges(doc);
    expect(edges).toHaveLength(1);
    const e = edges[0];
    expect(e).toMatchObject({
      id: "link-1",
      type: "cable",
      source: rt.id,
      sourceHandle: port(rt, "LAN1").portId,
      target: sw.id,
      targetHandle: port(sw, "1").portId,
    });
    expect(e?.data?.color).toBe("#f59e0b");
    expect(e?.data?.label).toBe(`${rt.name}:LAN1 ↔ ${sw.name}:1 · cat6 · 2 m`);
    expect(e?.data?.width).toBe(strokeWidthForSpeed(1000));
  });

  it("omits links whose devices are not in the view", () => {
    const { doc, sw, rt, port } = twoDeviceDoc();
    connectPorts(doc, port(rt, "LAN1"), port(sw, "1"), undefined, "l");
    doc.views[0].nodes = doc.views[0].nodes.filter((n) => n.ref !== rt.id);
    expect(docToEdges(doc)).toEqual([]);
  });

  it("uses view edge overrides", () => {
    const { doc, sw, rt, port } = twoDeviceDoc();
    connectPorts(doc, port(rt, "LAN1"), port(sw, "1"), undefined, "l");
    doc.views[0].edges = [{ ref: "l", color: "#ff0000", routing: "straight" }];
    const [e] = docToEdges(doc);
    expect(e?.data).toMatchObject({ color: "#ff0000", routing: "straight" });
  });

  it("labels cable-less links and indexes linked ports", () => {
    const { doc, sw, rt, port } = twoDeviceDoc();
    connectPorts(doc, port(rt, "LAN1"), port(sw, "1"), null, "l");
    expect(docToEdges(doc)[0]?.data?.label).toBe(`${rt.name}:LAN1 ↔ ${sw.name}:1`);
    expect(docToEdges(doc)[0]?.data?.color).toBe(cableColor(undefined));
    const index = indexDocument(doc);
    expect(index.linked.get(sw.id)?.[port(sw, "1").portId]?.peerLabel).toBe(`${rt.name}:LAN1`);
  });
});

describe("cable style", () => {
  it("colors by medium", () => {
    expect(cableColor({ medium: "copper" })).toBe("#f59e0b");
    expect(cableColor({ medium: "fiber-sm" })).toBe("#facc15");
    expect(cableColor({ medium: "fiber-mm" })).toBe("#22d3ee");
    expect(cableColor({ medium: "dac" })).toBe("#9ca3af");
    expect(cableColor({ medium: "x-weird" })).toBe(cableColor(undefined));
  });
  it("thickens with speed", () => {
    const widths = [100, 1000, 2500, 10000, 100000].map(strokeWidthForSpeed);
    expect([...widths].sort((a, b) => a - b)).toEqual(widths);
    expect(new Set(widths).size).toBe(widths.length);
  });
  it("derives link speed from both ends unless negotiated", () => {
    const p = (s: number[]) => ({ id: "x", name: "x", connector: "rj45" as const, speedsMbps: s });
    const link = { id: "l", a: { deviceId: "a", portId: "x" }, b: { deviceId: "b", portId: "x" } };
    expect(linkSpeedMbps(link, p([1000, 10000]), p([100, 2500]))).toBe(2500);
    expect(linkSpeedMbps({ ...link, negotiatedSpeedMbps: 1000 }, p([10000]), p([10000]))).toBe(
      1000,
    );
    expect(linkSpeedMbps(link, undefined, undefined)).toBeUndefined();
  });
  it("infers cables", () => {
    const rj = { id: "1", name: "1", connector: "rj45" as const };
    const sfp = { id: "2", name: "2", connector: "sfp+" as const };
    const q = { id: "3", name: "3", connector: "qsfp28" as const };
    expect(inferCable(rj, rj)).toEqual({ medium: "copper", category: "cat6" });
    expect(inferCable(sfp, q)).toEqual({ medium: "dac" });
    expect(inferCable(rj, sfp)).toBeUndefined();
  });
});

describe("layoutFaceplate", () => {
  it("puts the top row of a group on top and other rows on the bottom (column-major)", () => {
    const device = instantiateTemplate(tpl("switch"), { portCounts: { rj45: 24, sfp: 4 } });
    const plate = layoutFaceplate(device, "faceplate", new Set());
    expect(plate.ports).toHaveLength(28);
    const byName = new Map(device.ports.map((p) => [p.id, p.name]));
    const at = (name: string) => plate.ports.find((p) => byName.get(p.portId) === name);
    expect(at("1")?.side).toBe("top");
    expect(at("2")?.side).toBe("bottom");
    expect(at("1")?.cx).toBe(at("2")?.cx); // column-major: 1 above 2
    expect((at("2")?.cy ?? 0) - (at("1")?.cy ?? 0)).toBe(SLOT);
    expect((at("13")?.cx ?? 0) - (at("11")?.cx ?? 0)).toBeGreaterThan(SLOT); // gapEvery 6 widens
    expect(at("SFP+1")?.cx).toBeGreaterThan(at("24")?.cx ?? 0);
    // connectors stay inside the node
    for (const p of plate.ports) expect(p.cx + p.w / 2).toBeLessThanOrEqual(plate.width);
  });

  it("stacks front and rear faces for patch panels", () => {
    const device = instantiateTemplate(tpl("patch-panel"), { portCounts: { ports: 24 } });
    const plate = layoutFaceplate(device, "faceplate", new Set());
    expect(plate.bands.map((b) => b.face)).toEqual(["front", "rear"]);
    expect(plate.ports).toHaveLength(48);
    expect(plate.bands[1]?.top).toBeGreaterThan(plate.bands[0]?.top ?? 0);
  });
});

describe("mergeNodes", () => {
  it("keeps RF state and unchanged identity", () => {
    const { doc } = twoDeviceDoc();
    const first = docToNodes(doc);
    const withState = first.map((n) => ({
      ...n,
      measured: { width: 10, height: 10 },
      selected: true,
    }));
    const merged = mergeNodes(withState, docToNodes(doc));
    expect(merged[0]).toBe(withState[0]);
    const view = doc.views[0];
    const moved = {
      ...doc,
      views: [{ ...view, nodes: view.nodes.map((n, i) => (i === 0 ? { ...n, x: 80 } : n)) }],
    } as NetstackDocument;
    const merged2 = mergeNodes(withState, docToNodes(moved));
    expect(merged2[0]).not.toBe(withState[0]);
    expect(merged2[0]).toMatchObject({
      position: { x: 80, y: 0 },
      selected: true,
      measured: { width: 10, height: 10 },
    });
    expect(merged2[1]).toBe(withState[1]);
  });
});

describe.each(["home", "homelab", "campus"])("example %s", (name) => {
  const doc = load(name);
  it("has 0 semantic errors", () => {
    expect(validateSemantics(doc).filter((p) => p.severity === "error")).toEqual([]);
  });
  it("maps to exactly one flow node per view node, and edges for all links", () => {
    const nodes = docToNodes(doc);
    expect(nodes).toHaveLength(doc.views[0].nodes.length);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
    const edges = docToEdges(doc);
    expect(edges).toHaveLength(doc.links.length);
    // every edge handle exists as a placement in faceplate/compact nodes (so React Flow can attach it)
    const placed = new Map(
      (nodes.filter((n) => n.type === "device") as DeviceFlowNode[]).map((n) => [
        n.id,
        new Set(n.data.faceplate.ports.map((p) => p.portId)),
      ]),
    );
    for (const e of edges) {
      expect(placed.get(e.source)?.has(e.sourceHandle ?? "")).toBe(true);
      expect(placed.get(e.target)?.has(e.targetHandle ?? "")).toBe(true);
    }
    for (const n of nodes) {
      if (n.parentId) expect(nodes.some((p) => p.id === n.parentId)).toBe(true);
    }
  });
});

it("all generic templates lay out without overlapping ports", () => {
  for (const t of genericTemplates) {
    const device = instantiateTemplate(t);
    const plate = layoutFaceplate(device, "faceplate", new Set());
    const seen = new Set(plate.ports.map((p) => `${p.cx},${p.cy}`));
    expect(seen.size).toBe(plate.ports.length);
  }
});
