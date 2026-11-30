import { getTemplate } from "@netstack/catalog";
import {
  createDocument,
  type DeviceType,
  type NetstackDocument,
  validateSchema,
  validateSemantics,
} from "@netstack/format";
import { beforeEach, describe, expect, it } from "vitest";
import { createEditorStore, type EditorStore } from "./editor-store";

const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;
const SWITCH = tpl("switch");
const ROUTER = tpl("router");

let store: EditorStore;
const s = () => store.getState();
const doc = (): NetstackDocument => s().doc;
const past = () => store.temporal.getState().pastStates.length;
const portOf = (deviceId: string, name: string) => {
  const p = doc()
    .devices.find((d) => d.id === deviceId)
    ?.ports.find((x) => x.name === name);
  if (!p) throw new Error(`no port ${name}`);
  return { deviceId, portId: p.id };
};

beforeEach(() => {
  store = createEditorStore(createDocument("Test"));
});

describe("updateDevice as inspector commits", () => {
  it("one field commit is exactly one history entry and undo restores the value", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 });
    const n = past();
    s().updateDevice(id, { name: "core" });
    expect(past()).toBe(n + 1);
    s().updateDevice(id, { mgmt: { ipv4: "10.0.0.2" } });
    expect(past()).toBe(n + 2);
    s().updateDevice(id, { mgmt: undefined });
    expect(doc().devices[0]).not.toHaveProperty("mgmt");
    s().undo();
    expect(doc().devices[0]?.mgmt).toEqual({ ipv4: "10.0.0.2" });
    s().undo();
    expect(doc().devices[0]?.name).toBe("core");
    expect(validateSchema(doc()).ok).toBe(true);
  });

  it("setDeviceDisplay changes the view node only, as one entry", () => {
    const id = s().addDevice(SWITCH, { x: 0, y: 0 });
    const devices = doc().devices;
    const n = past();
    s().setDeviceDisplay(id, "icon");
    expect(doc().views[0].nodes[0]?.display).toBe("icon");
    expect(doc().devices).toBe(devices);
    expect(past()).toBe(n + 1);
    s().setDeviceDisplay(id, "icon");
    expect(past()).toBe(n + 1);
    const node = s().flow.nodes[0];
    expect(node?.type === "device" && node.data.display).toBe("icon");
  });
});

describe("updateDocumentMeta", () => {
  it("sets and clears the description and renames", () => {
    s().updateDocumentMeta({ description: "Home lab" });
    expect(doc().document.description).toBe("Home lab");
    s().updateDocumentMeta({ description: "" });
    expect(doc().document).not.toHaveProperty("description");
    s().updateDocumentMeta({ name: "Lab" });
    expect(doc().document.name).toBe("Lab");
    expect(validateSchema(doc()).ok).toBe(true);
  });
});

describe("swapLink", () => {
  it("exchanges endpoints and keeps the cable", () => {
    const a = s().addDevice(SWITCH, { x: 0, y: 0 });
    const b = s().addDevice(ROUTER, { x: 300, y: 0 });
    const res = s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    if (!res.ok) throw new Error("connect failed");
    const before = doc().links[0];
    s().swapLink(res.linkId);
    expect(doc().links[0]?.a).toEqual(before?.b);
    expect(doc().links[0]?.b).toEqual(before?.a);
    expect(doc().links[0]?.cable).toEqual(before?.cable);
    expect(s().flow.edges[0]?.source).toBe(a);
  });
});

describe("duplicateDevices", () => {
  it("copies devices with fresh ids, free names, +40 px and the cable between them", () => {
    const a = s().addDevice(SWITCH, { x: 16, y: 24 });
    const b = s().addDevice(ROUTER, { x: 400, y: 24 });
    s().updateDevice(a, {
      hostname: "sw.lan",
      serial: "SN1",
      assetTag: "AT1",
      mgmt: { ipv4: "10.0.0.2" },
      tags: ["core"],
    });
    s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    const n = past();
    const created = s().duplicateDevices([a, b]);
    expect(past()).toBe(n + 1);
    expect(created).toHaveLength(2);
    expect(doc().devices).toHaveLength(4);
    expect(doc().links).toHaveLength(2);

    const [copyA, copyB] = created.map((id) => doc().devices.find((d) => d.id === id));
    expect(copyA?.name).toBe("switch-1-copy");
    expect(copyB?.name).toBe("router-1-copy");
    expect(copyA?.tags).toEqual(["core"]);
    for (const k of ["hostname", "serial", "assetTag", "mgmt"] as const) {
      expect(copyA).not.toHaveProperty(k);
    }
    const original = doc().devices.find((d) => d.id === a);
    const ids = [...(original?.ports ?? []), ...(copyA?.ports ?? [])].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groupPortIds = copyA?.portGroups.flatMap((g) => g.portIds) ?? [];
    expect(groupPortIds.every((id) => copyA?.ports.some((p) => p.id === id))).toBe(true);

    const nodes = doc().views[0].nodes;
    expect(nodes.find((x) => x.ref === created[0])).toMatchObject({ x: 56, y: 64 });
    expect(nodes.find((x) => x.ref === created[1])).toMatchObject({ x: 440, y: 64 });
    expect(s().ui.selection).toEqual({
      deviceIds: created,
      linkIds: [],
      logicalLinkIds: [],
      groupIds: [],
    });
    expect(validateSchema(doc()).ok).toBe(true);
    expect(validateSemantics(doc()).filter((p) => p.severity === "error")).toEqual([]);

    s().duplicateDevices([a]);
    expect(doc().devices.at(-1)?.name).toBe("switch-1-copy-2");
    s().undo();
    s().undo();
    expect(doc().devices).toHaveLength(2);
  });

  it("ignores unknown ids and creates no history entry then", () => {
    s().addDevice(SWITCH, { x: 0, y: 0 });
    const n = past();
    expect(s().duplicateDevices(["nope"])).toEqual([]);
    expect(past()).toBe(n);
  });

  it("keeps a guest inside its host", () => {
    const host = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 120 }, { hostId: host, parentRef: host });
    const [copy] = s().duplicateDevices([vm]);
    expect(doc().devices.find((d) => d.id === copy)).toMatchObject({ hostId: host });
    expect(doc().views[0].nodes.find((n) => n.ref === copy)).toMatchObject({
      parentRef: host,
      x: 60,
      y: 160,
    });
  });
});

describe("selection actions", () => {
  it("selectAll selects every device and cable; clearSelection empties it", () => {
    const a = s().addDevice(SWITCH, { x: 0, y: 0 });
    const b = s().addDevice(ROUTER, { x: 300, y: 0 });
    s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    s().selectAll();
    expect(s().ui.selection.deviceIds.sort()).toEqual([a, b].sort());
    expect(s().ui.selection.linkIds).toHaveLength(1);
    expect(s().flow.nodes.every((n) => n.selected)).toBe(true);
    expect(s().flow.edges.every((e) => e.selected)).toBe(true);
    s().clearSelection();
    expect(s().ui.selection).toEqual({
      deviceIds: [],
      linkIds: [],
      logicalLinkIds: [],
      groupIds: [],
    });
    expect(s().flow.nodes.some((n) => n.selected)).toBe(false);
  });

  it("deleteSelection removes selected devices and cables in one entry, then does nothing", () => {
    const a = s().addDevice(SWITCH, { x: 0, y: 0 });
    const b = s().addDevice(ROUTER, { x: 300, y: 0 });
    s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    s().deleteSelection();
    expect(doc().devices).toHaveLength(2);
    const n = past();
    s().select({ deviceIds: [a], linkIds: [] });
    s().deleteSelection();
    expect(doc().devices.map((d) => d.id)).toEqual([b]);
    expect(doc().links).toEqual([]);
    expect(s().ui.selection.deviceIds).toEqual([]);
    expect(past()).toBe(n + 1);
    s().undo();
    expect(doc().devices).toHaveLength(2);
    expect(doc().links).toHaveLength(1);
  });

  it("selectProblem selects devices and links and requests focus", () => {
    const a = s().addDevice(SWITCH, { x: 0, y: 0 });
    const b = s().addDevice(ROUTER, { x: 300, y: 0 });
    const res = s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    if (!res.ok) throw new Error("connect failed");
    expect(s().ui.focusRequest).toBeNull();
    s().selectProblem({ entityIds: [res.linkId, a, "port-x", "unknown"] });
    expect(s().ui.selection).toEqual({
      deviceIds: [a],
      linkIds: [res.linkId],
      logicalLinkIds: [],
      groupIds: [],
    });
    expect(s().ui.focusRequest).toMatchObject({ deviceIds: [a], linkIds: [res.linkId], nonce: 1 });
    s().selectProblem({ entityIds: [b] });
    expect(s().ui.focusRequest?.nonce).toBe(2);
    // nothing resolvable: selection and focus stay
    s().selectProblem({ entityIds: ["nope"] });
    expect(s().ui.selection.deviceIds).toEqual([b]);
    expect(s().ui.focusRequest?.nonce).toBe(2);
  });

  it("the new-link review ends when another selection is made", () => {
    const a = s().addDevice(SWITCH, { x: 0, y: 0 });
    const b = s().addDevice(ROUTER, { x: 300, y: 0 });
    const res = s().connectPorts(portOf(b, "LAN1"), portOf(a, "1"));
    if (!res.ok) throw new Error("connect failed");
    s().select({ deviceIds: [], linkIds: [res.linkId] });
    s().setNewLink(res.linkId);
    expect(s().ui.newLinkId).toBe(res.linkId);
    s().select({ deviceIds: [], linkIds: [res.linkId] }); // same selection: review stays
    expect(s().ui.newLinkId).toBe(res.linkId);
    s().clearSelection();
    expect(s().ui.newLinkId).toBeNull();
  });
});
