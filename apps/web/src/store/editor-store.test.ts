import {
  genericTemplates,
  getTemplate,
  instantiateTemplate,
  registerTemplates,
} from "@netstack/catalog";
import { brandedTemplates } from "@netstack/catalog/branded";
import { resolvePortSets } from "@netstack/catalog/port-sets";
import {
  createDocument,
  type Device,
  type DeviceType,
  type NetstackDocument,
  validateSchema,
  validateSemantics,
} from "@netstack/format";
import { EdgeChangeset, NodeChangeset } from "@xyflow/react";
import { beforeEach, describe, expect, it } from "vitest";
import { createEditorStore, type EditorStore, HISTORY_LIMIT } from "./editor-store";
import type { DeviceFlowNode, FlowEdge, FlowNode } from "./mapping";

const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;

/** Template variant of the switch preset with explicit RJ45/SFP+ counts. */

function sizedSwitch(template: DeviceType, rj45: number, sfp: number): DeviceType {
  const d = instantiateTemplate(template, { portCounts: { rj45, sfp } });

  return { ...template, ports: d.ports, portGroups: d.portGroups };
}
const SWITCH = tpl("switch");
const ROUTER = tpl("router");

let store: EditorStore;
const s = () => store.getState();
const doc = () => s().doc;

function addTwo() {
  const a = s().addDevice(SWITCH, { x: 0, y: 0 });
  const b = s().addDevice(ROUTER, { x: 400, y: 0 });
  return { a, b };
}
const portOf = (deviceId: string, name: string) => {
  const p = doc()
    .devices.find((d) => d.id === deviceId)
    ?.ports.find((x) => x.name === name);
  if (!p) throw new Error(`no port ${name}`);
  return { deviceId, portId: p.id };
};
const errors = (d: NetstackDocument) => validateSemantics(d).filter((p) => p.severity === "error");

beforeEach(() => {
  store = createEditorStore(createDocument("Test"));
});

describe("addDevice", () => {
  it("adds device + view node, names with counter and bumps updatedAt", async () => {
    const before = doc().document.updatedAt;
    await new Promise((r) => setTimeout(r, 2));
    const id = s().addDevice(SWITCH, { x: 16, y: 32 });
    const id2 = s().addDevice(SWITCH, { x: 0, y: 0 }, { display: "compact" });
    expect(doc().devices.map((d) => d.name)).toEqual(["switch-1", "switch-2"]);
    expect(doc().views[0].nodes[0]).toMatchObject({ ref: id, x: 16, y: 32, display: "faceplate" });
    expect(doc().views[0].nodes[1]).toMatchObject({ ref: id2, display: "compact" });
    expect(doc().document.updatedAt > before).toBe(true);
    expect(validateSchema(doc()).ok).toBe(true);
    expect(errors(doc())).toEqual([]);
  });

  it("builds flow nodes for the new device", () => {
    const id = s().addDevice(SWITCH, { x: 8, y: 8 });
    expect(s().flow.nodes.map((n) => n.id)).toEqual([id]);
  });
});

describe("updateDevice", () => {
  it("patches fields, deletes undefined ones and ignores unknown ids", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 });
    s().updateDevice(id, { name: "core", hostname: "core.lan" });
    expect(doc().devices[0]).toMatchObject({ name: "core", hostname: "core.lan" });
    s().updateDevice(id, { hostname: undefined });
    expect(doc().devices[0]).not.toHaveProperty("hostname");
    const ref = doc();
    s().updateDevice("nope", { name: "x" });
    expect(doc()).toBe(ref);
  });
});

describe("connectPorts", () => {
  it("links two ports with an inferred cat6 copper cable", () => {
    const { a, b } = addTwo();
    const res = s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    expect(res.ok).toBe(true);
    expect(doc().links).toHaveLength(1);
    expect(doc().links[0]).toMatchObject({
      a: portOf(b, "LAN1"),
      b: portOf(a, "1"),
      cable: { medium: "copper", category: "cat6" },
    });
    expect(s().flow.edges).toHaveLength(1);
    expect(errors(doc())).toEqual([]);
  });

  it("infers dac for cage<->cage and no cable for other combinations", () => {
    const hv = tpl("hypervisor");
    const sw = sizedSwitch(tpl("switch"), 24, 4);
    const h = s().addDevice(hv, { x: 0, y: 0 });
    const w = s().addDevice(sw, { x: 0, y: 200 });
    s().connectPorts(portOf(h, "SFP+1"), portOf(w, "SFP+1"));
    s().connectPorts(portOf(h, "SFP+2"), portOf(w, "1"));
    expect(doc().links[0]?.cable).toEqual({ medium: "dac" });
    expect(doc().links[1]).not.toHaveProperty("cable");
  });

  it("honours an explicit cable and null (no cable)", () => {
    const { a, b } = addTwo();
    s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"), {
      medium: "fiber-sm",
      category: "os2",
      lengthM: 30,
    });
    s().connectPorts(portOf(b, "LAN2"), portOf(a, "2"), null);
    expect(doc().links[0]?.cable).toEqual({ medium: "fiber-sm", category: "os2", lengthM: 30 });
    expect(doc().links[1]).not.toHaveProperty("cable");
  });

  it("rejects same port, occupied ports and unknown ports", () => {
    const { a, b } = addTwo();
    const p = portOf(a, "1");
    expect(s().connectPorts(p, p)).toEqual({ ok: false, error: "same-port" });
    expect(s().connectPorts(portOf(b, "LAN1"), p).ok).toBe(true);
    expect(s().connectPorts(portOf(b, "LAN2"), p)).toEqual({ ok: false, error: "port-occupied" });
    expect(s().connectPorts(p, portOf(b, "LAN3"))).toEqual({ ok: false, error: "port-occupied" });
    expect(s().connectPorts({ deviceId: a, portId: "zzz" }, portOf(b, "LAN3"))).toEqual({
      ok: false,
      error: "unknown-port",
    });
    expect(doc().links).toHaveLength(1);
  });

  it("allows connecting two ports of the same device", () => {
    const { a } = addTwo();
    expect(s().connectPorts(portOf(a, "1"), portOf(a, "2")).ok).toBe(true);
  });

  it("a rejected connect creates no history entry", () => {
    const { a } = addTwo();
    const n = store.temporal.getState().pastStates.length;
    s().connectPorts(portOf(a, "1"), portOf(a, "1"));
    expect(store.temporal.getState().pastStates).toHaveLength(n);
  });
});

describe("updateLink / removeLinks", () => {
  it("updates cable and removes links (also from logical members and view edges)", () => {
    const { a, b } = addTwo();
    const res = s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    if (!res.ok) throw new Error("connect");
    s().updateLink(res.linkId, { cable: { medium: "copper", category: "cat6a", lengthM: 2 } });
    expect(doc().links[0]?.cable).toMatchObject({ category: "cat6a", lengthM: 2 });
    s().updateLink(res.linkId, { cable: undefined });
    expect(doc().links[0]).not.toHaveProperty("cable");
    s().removeLinks([res.linkId]);
    expect(doc().links).toEqual([]);
    expect(s().flow.edges).toEqual([]);
  });
});

describe("removeDevices cascade", () => {
  it("removes links, logical endpoints, hosted devices, view nodes and gateway refs", () => {
    const sw = s().addDevice(SWITCH, { x: 0, y: 0 });
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 200 });
    const vm = s().addDevice(tpl("vm"), { x: 10, y: 10 }, { parentRef: hv, hostId: hv });
    const rt = s().addDevice(ROUTER, { x: 400, y: 0 });
    const l1 = s().connectPorts(portOf(rt, "LAN1"), portOf(sw, "1"));
    const l2 = s().connectPorts(portOf(hv, "eth0"), portOf(sw, "2"));
    if (!l1.ok || !l2.ok) throw new Error("connect");
    const l3 = s().connectPorts(portOf(vm, "eth0"), portOf(hv, "eth1"), null);
    if (!l3.ok) throw new Error("connect");
    // Logical links + network, written through the doc directly (no action yet).
    const withExtras = structuredClone(doc());
    withExtras.logicalLinks = [
      { id: "ll-vpn", kind: "vpn", endpoints: [{ deviceId: rt }, { deviceId: sw }] },
      {
        id: "ll-lag",
        kind: "lag",
        endpoints: [{ deviceId: rt }, { deviceId: sw }, { deviceId: hv }],
        memberLinkIds: [l1.linkId, l2.linkId],
      },
    ];
    withExtras.networks = [{ id: "n1", name: "lan", gatewayDeviceId: rt }];
    s().loadDocument(withExtras);

    s().removeDevices([hv]);
    const d = doc();
    expect(d.devices.map((x) => x.id).sort()).toEqual([sw, rt].sort());
    expect(d.links.map((l) => l.id)).toEqual([l1.linkId]);
    expect(d.logicalLinks.map((l) => l.id)).toEqual(["ll-vpn", "ll-lag"]);
    const lag = d.logicalLinks[1];
    expect(lag?.endpoints.map((e) => e.deviceId)).toEqual([rt, sw]);
    expect(lag?.memberLinkIds).toEqual([l1.linkId]);
    expect(d.views[0].nodes.map((n) => n.ref).sort()).toEqual([sw, rt].sort());
    expect(errors(d)).toEqual([]);

    s().removeDevices([rt]);
    expect(doc().logicalLinks).toEqual([]); // both remaining logical links dropped (< 2 endpoints)
    expect(doc().links).toEqual([]);
    expect(doc().networks[0]).not.toHaveProperty("gatewayDeviceId");
    expect(s().flow.nodes.map((n) => n.id)).toEqual([sw]);
    expect(s().flow.edges).toEqual([]);
    expect(errors(doc())).toEqual([]);
  });

  it("removing a host removes its guests", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    s().addDevice(tpl("vm"), { x: 10, y: 10 }, { parentRef: hv, hostId: hv });
    s().addDevice(tpl("container"), { x: 10, y: 60 }, { parentRef: hv, hostId: hv });
    s().removeDevices([hv]);
    expect(doc().devices).toEqual([]);
    expect(doc().views[0].nodes).toEqual([]);
  });

  it("unknown ids are a no-op without history entry", () => {
    addTwo();
    const n = store.temporal.getState().pastStates.length;
    s().removeDevices(["nope"]);
    expect(store.temporal.getState().pastStates).toHaveLength(n);
  });

  it("removeEntities removes devices and links in one history entry", () => {
    const { a, b } = addTwo();
    const l = s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    const c = s().addDevice(tpl("pc"), { x: 0, y: 300 });
    const l2 = s().connectPorts(portOf(c, "eth0"), portOf(a, "2"));
    if (!l.ok || !l2.ok) throw new Error("connect");
    const n = store.temporal.getState().pastStates.length;
    s().removeEntities({ deviceIds: [c], linkIds: [l.linkId] });
    expect(doc().links).toEqual([]);
    expect(doc().devices.map((d) => d.id)).toEqual([a, b]);
    expect(store.temporal.getState().pastStates).toHaveLength(n + 1);
  });
});

describe("moveNodes / setViewport", () => {
  it("writes positions and creates missing view nodes for known entities only", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 });
    const other = s().addDevice(ROUTER, { x: 0, y: 0 });
    // simulate a missing view node
    const missing = structuredClone(doc());
    missing.views[0].nodes = missing.views[0].nodes.filter((n) => n.ref !== other);
    s().loadDocument(missing);
    s().moveNodes({ [id]: { x: 40, y: 48 }, [other]: { x: 8, y: 16 }, ghost: { x: 1, y: 1 } });
    expect(doc().views[0].nodes.find((n) => n.ref === id)).toMatchObject({ x: 40, y: 48 });
    expect(doc().views[0].nodes.find((n) => n.ref === other)).toMatchObject({ x: 8, y: 16 });
    expect(doc().views[0].nodes.some((n) => n.ref === "ghost")).toBe(false);
    expect(s().flow.nodes.find((n) => n.id === id)?.position).toEqual({ x: 40, y: 48 });
  });

  it("moving to the same position is a no-op", () => {
    const id = s().addDevice(SWITCH, { x: 5, y: 5 });
    const ref = doc();
    s().moveNodes({ [id]: { x: 5, y: 5 } });
    expect(doc()).toBe(ref);
  });

  it("setViewport is stored but not recorded in history", () => {
    s().addDevice(SWITCH, { x: 0, y: 0 });
    const n = store.temporal.getState().pastStates.length;
    s().setViewport({ x: 10, y: 20, zoom: 0.5 });
    expect(doc().views[0].viewport).toEqual({ x: 10, y: 20, zoom: 0.5 });
    expect(store.temporal.getState().pastStates).toHaveLength(n);
    expect(store.temporal.getState().isTracking).toBe(true);
  });
});

describe("undo / redo", () => {
  it("undoes and redoes each action", () => {
    expect(s().canUndo()).toBe(false);
    const { a, b } = addTwo();
    s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    expect(doc().links).toHaveLength(1);
    s().undo();
    expect(doc().links).toHaveLength(0);
    expect(s().flow.edges).toHaveLength(0);
    expect(s().canRedo()).toBe(true);
    s().redo();
    expect(doc().links).toHaveLength(1);
    expect(s().flow.edges).toHaveLength(1);
    s().undo();
    s().undo();
    expect(doc().devices).toHaveLength(1);
    s().undo();
    expect(doc().devices).toHaveLength(0);
    expect(s().canUndo()).toBe(false);
  });

  it("a new action clears the redo stack", () => {
    s().addDevice(SWITCH, { x: 0, y: 0 });
    s().undo();
    expect(s().canRedo()).toBe(true);
    s().addDevice(ROUTER, { x: 0, y: 0 });
    expect(s().canRedo()).toBe(false);
  });

  it("a drag (pause .. endDrag) is exactly one history entry", () => {
    const a = s().addDevice(SWITCH, { x: 0, y: 0 });
    const b = s().addDevice(ROUTER, { x: 200, y: 0 });
    const n = store.temporal.getState().pastStates.length;
    s().beginDrag();
    // RF streams position changes into the flow slice only
    for (let i = 1; i <= 20; i++) {
      s().applyNodeChanges(
        new NodeChangeset<FlowNode>([
          { id: a, type: "position", position: { x: i * 8, y: i * 8 }, dragging: true },
          { id: b, type: "position", position: { x: 200 + i * 8, y: 0 }, dragging: true },
        ]),
      );
    }
    expect(store.temporal.getState().pastStates).toHaveLength(n);
    expect(doc().views[0].nodes[0]).toMatchObject({ x: 0, y: 0 }); // doc untouched while dragging
    expect(s().flow.nodes.find((x) => x.id === a)?.position).toEqual({ x: 160, y: 160 });
    s().endDrag([
      { id: a, x: 160, y: 160 },
      { id: b, x: 360, y: 0 },
    ]);
    expect(store.temporal.getState().pastStates).toHaveLength(n + 1);
    expect(doc().views[0].nodes.find((x) => x.ref === a)).toMatchObject({ x: 160, y: 160 });
    s().undo();
    expect(doc().views[0].nodes.find((x) => x.ref === a)).toMatchObject({ x: 0, y: 0 });
    expect(doc().views[0].nodes.find((x) => x.ref === b)).toMatchObject({ x: 200, y: 0 });
    expect(s().flow.nodes.find((x) => x.id === a)?.position).toEqual({ x: 0, y: 0 });
    expect(doc().devices).toHaveLength(2); // only the move was undone
  });

  it("undo keeps the current viewport", () => {
    s().addDevice(SWITCH, { x: 0, y: 0 });
    s().setViewport({ x: 1, y: 2, zoom: 2 });
    s().addDevice(ROUTER, { x: 0, y: 0 });
    s().setViewport({ x: 5, y: 6, zoom: 1.5 });
    s().undo();
    expect(doc().devices).toHaveLength(1);
    expect(doc().views[0].viewport).toEqual({ x: 5, y: 6, zoom: 1.5 });
  });

  it(`limits history to ${HISTORY_LIMIT} entries`, () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 });
    for (let i = 0; i < HISTORY_LIMIT + 30; i++) s().moveNodes({ [id]: { x: i + 1, y: 0 } });
    expect(store.temporal.getState().pastStates).toHaveLength(HISTORY_LIMIT);
  });

  it("loadDocument clears history and selection", () => {
    s().addDevice(SWITCH, { x: 0, y: 0 });
    s().select({ deviceIds: [doc().devices[0]?.id ?? ""] });
    s().loadDocument(createDocument("Other"));
    expect(s().canUndo()).toBe(false);
    expect(s().canRedo()).toBe(false);
    expect(s().ui.selection).toEqual({
      deviceIds: [],
      linkIds: [],
      logicalLinkIds: [],
      groupIds: [],
    });
    expect(doc().document.name).toBe("Other");
    expect(s().flow.nodes).toEqual([]);
    expect(store.temporal.getState().isTracking).toBe(true);
  });
});

describe("flow sync", () => {
  it("preserves measured / selected by id across document changes", () => {
    const { a, b } = addTwo();
    s().applyNodeChanges(
      new NodeChangeset<FlowNode>([
        { id: a, type: "dimensions", dimensions: { width: 200, height: 80 } },
        { id: a, type: "select", selected: true },
      ]),
    );
    expect(s().ui.selection.deviceIds).toEqual([a]);
    s().moveNodes({ [b]: { x: 500, y: 8 } });
    const node = s().flow.nodes.find((n) => n.id === a) as DeviceFlowNode;
    expect(node.measured).toEqual({ width: 200, height: 80 });
    expect(node.selected).toBe(true);
    expect(s().ui.selection.deviceIds).toEqual([a]);
  });

  it("keeps identity of unchanged nodes", () => {
    const { a, b } = addTwo();
    const before = s().flow.nodes.find((n) => n.id === a);
    s().moveNodes({ [b]: { x: 500, y: 8 } });
    expect(s().flow.nodes.find((n) => n.id === a)).toBe(before);
  });

  it("prunes selection of removed entities", () => {
    const { a, b } = addTwo();
    s().select({ deviceIds: [a, b] });
    s().removeDevices([a]);
    expect(s().ui.selection.deviceIds).toEqual([b]);
  });

  it("derives selection from edge selection changes", () => {
    const { a, b } = addTwo();
    const l = s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    if (!l.ok) throw new Error("connect");
    s().applyEdgeChanges(
      new EdgeChangeset<FlowEdge>([{ id: l.linkId, type: "select", selected: true }]),
    );
    expect(s().ui.selection.linkIds).toEqual([l.linkId]);
    expect(s().flow.edges[0]?.selected).toBe(true);
  });

  it("ignores RF remove changes (deletion goes through store actions)", () => {
    const { a } = addTwo();
    s().applyNodeChanges(new NodeChangeset<FlowNode>([{ id: a, type: "remove" }]));
    expect(s().flow.nodes.some((n) => n.id === a)).toBe(true);
  });

  it("select() marks flow nodes and edges", () => {
    const { a, b } = addTwo();
    s().select({ deviceIds: [b] });
    expect(
      s()
        .flow.nodes.filter((n) => n.selected)
        .map((n) => n.id),
    ).toEqual([b]);
    s().select({ deviceIds: [a] });
    expect(
      s()
        .flow.nodes.filter((n) => n.selected)
        .map((n) => n.id),
    ).toEqual([a]);
  });
});

describe("every generic template adds cleanly", () => {
  it.each(genericTemplates.map((t) => [t.catalogId, t] as const))("%s", (_id, t) => {
    s().addDevice(t, { x: 0, y: 0 });
    expect(validateSchema(doc()).ok).toBe(true);
    expect(errors(doc())).toEqual([]);
  });
});

describe("port sets and placement", () => {
  const past = () => store.temporal.getState().pastStates.length;
  const countOf = (id: string, name: string) =>
    doc()
      .devices.find((d) => d.id === id)
      ?.ports.filter((p) => p.name.startsWith(name)).length;
  const rj45Group = (id: string) => {
    const d = doc().devices.find((x) => x.id === id);
    const g = d?.portGroups.find((x) => x.portIds.length > 0 && x.id.includes("rj45"));
    if (!g) throw new Error("no rj45 group");
    return g;
  };

  it("grows a set and undo restores the exact previous document", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 }, undefined, { rj45: 8 });
    const before = structuredClone(doc());
    const n = past();
    const r = s().resizePortSet(id, "rj45", 12);
    expect(r.ok).toBe(true);
    expect(rj45Group(id).portIds).toHaveLength(12);
    expect(past()).toBe(n + 1);
    expect(errors(doc())).toEqual([]);
    s().undo();
    expect(doc()).toEqual(before);
  });

  it("blocks a shrink over a physical link without changing anything", () => {
    const { a, b } = addTwo();
    const g = rj45Group(a);
    const last = g.portIds[g.portIds.length - 1] as string;
    const first = doc().devices.find((d) => d.id === b)?.ports[0];
    const res = s().connectPorts(
      { deviceId: a, portId: last },
      { deviceId: b, portId: first?.id as string },
    );
    expect(res.ok).toBe(true);
    const before = doc();
    const n = past();
    const r = s().resizePortSet(a, "rj45", 1);
    expect(r).toEqual({ ok: false, error: "ports-in-use", portIds: [last] });
    expect(doc()).toBe(before);
    expect(past()).toBe(n);
  });

  it("blocks a shrink over a logical link endpoint with a port id", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 });
    const other = s().addDevice(ROUTER, { x: 400, y: 0 });
    const g = rj45Group(id);
    const last = g.portIds[g.portIds.length - 1] as string;
    const next = structuredClone(doc());
    next.logicalLinks = [
      {
        id: "ll",
        kind: "vpn",
        endpoints: [{ deviceId: id, portId: last }, { deviceId: other }],
      },
    ];
    s().loadDocument(next);
    const n = past();
    const r = s().resizePortSet(id, "rj45", 1);
    expect(r).toEqual({ ok: false, error: "ports-in-use", portIds: [last] });
    expect(past()).toBe(n);
  });

  it("shrinks free ports out of ports and group", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 }, undefined, { rj45: 8 });
    const removed = rj45Group(id).portIds.slice(4);
    expect(s().resizePortSet(id, "rj45", 4).ok).toBe(true);
    expect(rj45Group(id).portIds).toHaveLength(4);
    const ids = new Set(
      doc()
        .devices.find((d) => d.id === id)
        ?.ports.map((p) => p.id),
    );
    for (const p of removed) expect(ids.has(p)).toBe(false);
    expect(errors(doc())).toEqual([]);
  });

  it("clamps the count to the set range and reports unknown sets", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 });
    const set = resolvePortSets(doc().devices[0] as Device).find((x) => x.id === "rj45");
    if (!set) throw new Error("no set");
    s().resizePortSet(id, "rj45", 100000);
    expect(rj45Group(id).portIds).toHaveLength(set.max);
    s().resizePortSet(id, "rj45", -5);
    expect(rj45Group(id).portIds).toHaveLength(set.min);
    expect(s().resizePortSet(id, "nope", 3)).toEqual({ ok: false, error: "unknown-group" });
  });

  it("duplicate keeps group ids and groups reference the copy's ports", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 });
    const [copyId] = s().duplicateDevices([id]);
    const src = doc().devices.find((d) => d.id === id) as Device;
    const copy = doc().devices.find((d) => d.id === copyId) as Device;
    expect(copy.portGroups.map((g) => g.id)).toEqual(src.portGroups.map((g) => g.id));
    const own = new Set(copy.ports.map((p) => p.id));
    for (const g of copy.portGroups) for (const p of g.portIds) expect(own.has(p)).toBe(true);
    expect(errors(doc())).toEqual([]);
  });

  it("addDevice with portCounts yields that many ports", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 }, undefined, { rj45: 6, sfp: 0 });
    expect(countOf(id, "")).toBe(doc().devices[0]?.ports.length);
    expect(rj45Group(id).portIds).toHaveLength(6);
  });

  it("placement and lastPortCounts are not history", () => {
    const n = past();
    s().requestPlacement({ catalogId: "generic/switch", at: { kind: "center" } });
    expect(s().ui.placement).toEqual({ catalogId: "generic/switch", at: { kind: "center" } });
    s().rememberPortCounts("generic/switch", { rj45: 12 });
    expect(s().ui.lastPortCounts).toEqual({ "generic/switch": { rj45: 12 } });
    s().cancelPlacement();
    expect(s().ui.placement).toBeNull();
    expect(past()).toBe(n);
    s().requestPlacement({ catalogId: "x", at: { kind: "point", x: 1, y: 2 } });
    s().loadDocument(createDocument("Other"));
    expect(s().ui.placement).toBeNull();
    expect(s().ui.lastPortCounts).toEqual({ "generic/switch": { rj45: 12 } });
  });
});

describe("changeDeviceModel", () => {
  const SG108E = "tp-link/tl-sg108e";
  beforeEach(() => registerTemplates(brandedTemplates));

  it("swaps the model, keeps cables and is one undoable step", () => {
    const { a, b } = addTwo();
    const link = s().connectPorts(
      portOf(a, "1"),
      portOf(b, doc().devices[1]?.ports[0]?.name ?? ""),
    );
    expect(link.ok).toBe(true);
    const before = doc();
    const portIds = before.devices[0]?.ports.map((p) => p.id);
    const undoDepth = store.temporal.getState().pastStates.length;

    expect(s().changeDeviceModel(a, SG108E)).toBe(true);

    expect(store.temporal.getState().pastStates.length).toBe(undoDepth + 1);
    const device = doc().devices.find((d) => d.id === a);
    expect(device?.catalogRef?.catalogId).toBe(SG108E);
    expect(device?.vendor).toBe("TP-Link");
    expect(device?.name).toBe(before.devices[0]?.name);
    expect(device?.ports.map((p) => p.id)).toEqual(portIds);
    expect(doc().links).toHaveLength(1);
    expect(doc().links[0]?.a.portId).toBe(portIds?.[0]);
    expect(errors(doc())).toEqual([]);
    expect(s().flow.nodes.some((n) => n.id === a)).toBe(true);

    s().undo();
    expect(doc().devices.find((d) => d.id === a)).toEqual(before.devices.find((d) => d.id === a));
    expect(doc().links).toEqual(before.links);
    s().redo();
    expect(doc().devices.find((d) => d.id === a)?.catalogRef?.catalogId).toBe(SG108E);
    expect(doc().links).toHaveLength(1);
  });

  it("removes cables and references of ports without a target in the same step", () => {
    const { a, b } = addTwo();
    const bPort = doc().devices[1]?.ports[0]?.name ?? "";
    s().connectPorts(portOf(a, "1"), portOf(b, bPort));
    s().connectPorts(
      portOf(a, "2"),
      portOf(doc().devices[1]?.id ?? "", doc().devices[1]?.ports[1]?.name ?? ""),
    );
    const before = doc();
    // Force port 1 away.
    const first = before.devices[0]?.ports[0]?.id ?? "";
    expect(s().changeDeviceModel(a, SG108E, { [first]: null })).toBe(true);
    expect(doc().links).toHaveLength(1);
    expect(doc().links[0]?.a.portId).toBe(before.devices[0]?.ports[1]?.id);
    expect(errors(doc())).toEqual([]);
    s().undo();
    expect(doc().links).toHaveLength(2);
  });

  it("changes nothing for unknown ids, virtual devices and invalid mappings", () => {
    const { a } = addTwo();
    const vm = s().addDevice(tpl("vm"), { x: 0, y: 200 });
    const d = doc();
    const ports = d.devices.find((x) => x.id === a)?.ports ?? [];
    expect(s().changeDeviceModel("nope", SG108E)).toBe(false);
    expect(s().changeDeviceModel(a, "nope/nope")).toBe(false);
    expect(s().changeDeviceModel(vm, SG108E)).toBe(false);
    expect(
      s().changeDeviceModel(a, SG108E, { [ports[0]?.id ?? ""]: 3, [ports[1]?.id ?? ""]: 3 }),
    ).toBe(false);
    expect(doc()).toBe(d);
  });
});
