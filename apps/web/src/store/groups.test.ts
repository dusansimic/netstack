import { readFileSync } from "node:fs";
import { getTemplate } from "@netstack/catalog";
import {
  createDocument,
  type DeviceType,
  type NetstackDocument,
  parseDocument,
  validateSemantics,
} from "@netstack/format";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addGroup,
  canHost,
  detachFromHost,
  freeRackSlot,
  growHostToFit,
  removeEntities,
  reparentNode,
  resizeNode,
  setDeviceGroup as setDeviceGroupOp,
  updateGroup,
} from "./doc-ops";
import { createEditorStore, type EditorStore } from "./editor-store";
import { docToNodes } from "./mapping";

const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;
const examples = new URL("../../../../packages/format/examples/", import.meta.url);
const homelab = (): NetstackDocument => {
  const r = parseDocument(readFileSync(new URL("homelab.netstack.json", examples), "utf8"));
  if (!r.doc) throw new Error("cannot parse homelab");
  return r.doc;
};

let store: EditorStore;
const s = () => store.getState();
const doc = () => s().doc;
const node = (ref: string) => doc().views[0].nodes.find((n) => n.ref === ref);
const device = (id: string) => doc().devices.find((d) => d.id === id);
const group = (id: string) => doc().groups.find((g) => g.id === id);
const past = () => store.temporal.getState().pastStates.length;

beforeEach(() => {
  store = createEditorStore(createDocument("T"));
});

const box = (w = 640, h = 440) => ({ width: w, height: h });

describe("addGroup / updateGroup", () => {
  it("creates a group with a sized view node and unique names", () => {
    const a = s().addGroup("room", { x: 10, y: 20 }, box(480, 320));
    const b = s().addGroup("room", { x: 600, y: 20 }, box(480, 320));
    expect(group(a)).toMatchObject({ kind: "room", name: "room-1" });
    expect(group(b)?.name).toBe("room-2");
    expect(node(a)).toMatchObject({ x: 10, y: 20, width: 480, height: 320 });
    expect(group(a)?.parentId).toBeUndefined();
    expect(past()).toBe(2);
  });
  it("a rack defaults to 42 U", () => {
    const r = s().addGroup("rack", { x: 0, y: 0 }, box(280, 600));
    expect(group(r)).toMatchObject({ name: "rack-1", heightU: 42 });
  });
  it("nests in the enclosing group and grows the ancestors to contain it", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box(480, 320));
    const rack = s().addGroup("rack", { x: 32, y: 28 }, { ...box(280, 600), parentRef: room });
    expect(group(rack)?.parentId).toBe(room);
    expect(node(rack)).toMatchObject({ parentRef: room, x: 32, y: 28 });
    expect(node(room)?.height).toBe(28 + 600 + 12);
    expect(node(room)?.width).toBe(480);
    // renders as a child group with a higher z than its parent
    const nodes = docToNodes(doc());
    const z = (id: string) => nodes.find((n) => n.id === id)?.zIndex ?? 0;
    expect(z(rack)).toBeGreaterThan(z(room));
    expect(z(rack)).toBeLessThan(0);
  });
  it("updateGroup patches and deletes keys", () => {
    const r = s().addGroup("rack", { x: 0, y: 0 }, box());
    s().updateGroup(r, { name: "core", address: "Main St" });
    expect(group(r)).toMatchObject({ name: "core", address: "Main St" });
    s().updateGroup(r, { address: undefined });
    expect(group(r)?.address).toBeUndefined();
    const d = doc();
    expect(updateGroup(structuredClone(d), "nope", { name: "x" })).toBe(false);
  });
});

describe("removeEntities with groups keeps the contents", () => {
  it("re-parents child nodes and groups, keeping absolute positions", () => {
    const site = s().addGroup("site", { x: 100, y: 100 }, box());
    const room = s().addGroup("room", { x: 40, y: 40 }, { ...box(480, 320), parentRef: site });
    const sw = s().addDevice(tpl("switch"), { x: 20, y: 60 }, { parentRef: room, groupId: room });
    s().removeGroups([room]);
    expect(group(room)).toBeUndefined();
    expect(node(room)).toBeUndefined();
    // moved up to the site: absolute (100+40+20, 100+40+60)
    expect(node(sw)).toMatchObject({ parentRef: site, x: 60, y: 100 });
    expect(device(sw)?.groupId).toBe(site);
  });
  it("top-level group: children become top level; ids and rack placements are cleaned", () => {
    const room = s().addGroup("room", { x: 100, y: 100 }, box());
    const rack = s().addGroup("rack", { x: 10, y: 30 }, { ...box(280, 600), parentRef: room });
    const sw = s().addDevice(tpl("switch"), { x: 5, y: 40 }, { parentRef: rack });
    s().commitDrag([{ id: sw, x: 5, y: 40, ax: 115, ay: 170, parent: rack }], {});
    expect(device(sw)?.rack?.groupId).toBe(rack);
    s().removeGroups([rack]);
    expect(device(sw)?.rack).toBeUndefined();
    expect(device(sw)?.groupId).toBe(room); // handed to the surviving ancestor, like its node
    expect(group(rack)).toBeUndefined();
    expect(node(sw)).toMatchObject({ parentRef: room, x: 115 - 100, y: 170 - 100 });
  });
  it("child groups move to the removed group's parent; nested deletes in one call work", () => {
    const a = s().addGroup("site", { x: 0, y: 0 }, box(1000, 800));
    const b = s().addGroup("building", { x: 20, y: 40 }, { ...box(640, 440), parentRef: a });
    const c = s().addGroup("room", { x: 20, y: 40 }, { ...box(300, 200), parentRef: b });
    s().removeGroups([b]);
    expect(group(c)?.parentId).toBe(a);
    expect(node(c)).toMatchObject({ parentRef: a, x: 40, y: 80 });
    s().removeGroups([a, c]);
    expect(doc().groups).toHaveLength(0);
    expect(doc().views[0].nodes).toHaveLength(0);
  });
  it("two nested groups deleted together re-parent devices to the surviving ancestor", () => {
    const site = s().addGroup("site", { x: 0, y: 0 }, box(1000, 800));
    const room = s().addGroup("room", { x: 20, y: 40 }, { ...box(640, 440), parentRef: site });
    const rack = s().addGroup("rack", { x: 20, y: 40 }, { ...box(280, 600), parentRef: room });
    const sw = s().addDevice(tpl("switch"), { x: 8, y: 30 }, { parentRef: rack });
    const pc = s().addDevice(tpl("pc"), { x: 50, y: 50 }, { parentRef: room, groupId: room });
    s().removeGroups([room, rack]);
    expect(node(sw)).toMatchObject({ parentRef: site, x: 48, y: 110 });
    expect(device(pc)?.groupId).toBe(site);
    expect(node(pc)).toMatchObject({ parentRef: site, x: 70, y: 90 });
  });
  it("removeEntities ignores unknown group ids and removes devices together with groups", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box());
    const sw = s().addDevice(tpl("switch"), { x: 5, y: 40 }, { parentRef: room, groupId: room });
    s().removeEntities({ groupIds: [room, "ghost"], deviceIds: [sw] });
    expect(doc().devices).toHaveLength(0);
    expect(doc().groups).toHaveLength(0);
    const d = structuredClone(doc());
    removeEntities(d, { groupIds: ["ghost"] });
    expect(d.groups).toHaveLength(0);
  });
});

describe("freeRackSlot", () => {
  const base = () => {
    const d = createDocument("T");
    d.groups.push({ id: "r", kind: "rack", name: "r", heightU: 6 });
    return d;
  };
  const dev = (d: NetstackDocument, id: string, uStart: number, uHeight: number, face = "front") =>
    d.devices.push({
      id,
      name: id,
      category: "pc",
      ports: [],
      portGroups: [],
      rack: { groupId: "r", uStart, uHeight, face: face as "front" },
    } as never);
  it("returns U1 for an empty rack and the lowest gap that fits", () => {
    const d = base();
    expect(freeRackSlot(d, "r", 2)).toBe(1);
    dev(d, "a", 1, 2);
    dev(d, "b", 5, 1);
    expect(freeRackSlot(d, "r", 1)).toBe(3);
    expect(freeRackSlot(d, "r", 2)).toBe(3);
    expect(freeRackSlot(d, "r", 3)).toBe(6); // no gap of 3 inside U1-U6: first slot above everything
  });
  it("ignores the excluded device and other faces", () => {
    const d = base();
    dev(d, "a", 1, 2);
    dev(d, "rear", 3, 1, "rear");
    expect(freeRackSlot(d, "r", 1, "a")).toBe(1);
    expect(freeRackSlot(d, "r", 1)).toBe(3);
    expect(freeRackSlot(d, "r", 1, undefined, "rear")).toBe(1);
  });
  it("is unbounded when the rack has no height", () => {
    const d = base();
    delete d.groups[0]?.heightU;
    dev(d, "a", 1, 50);
    expect(freeRackSlot(d, "r", 3)).toBe(51);
  });
});

describe("reparentNode", () => {
  /** room (at 100,100) > rack (at 20,40); a switch and a pc at the top level. */
  function layout() {
    const room = s().addGroup("room", { x: 100, y: 100 }, box(480, 320));
    const rack = s().addGroup("rack", { x: 20, y: 40 }, { ...box(280, 600), parentRef: room });
    const sw = s().addDevice(tpl("switch"), { x: 700, y: 100 });
    const pc = s().addDevice(tpl("pc"), { x: 700, y: 300 });
    return { room, rack, sw, pc };
  }
  const reparent = (ref: string, parent: string | null, at: { x: number; y: number }) =>
    s().commitDrag([{ id: ref, x: 0, y: 0, ax: at.x, ay: at.y, parent }], {});

  it("device into a rack: rack placement at the lowest free U, groupId removed, relative position", () => {
    const { room, rack, sw, pc } = layout();
    s().updateDevice(sw, { groupId: room });
    reparent(sw, rack, { x: 150, y: 200 });
    expect(device(sw)?.rack).toEqual({ groupId: rack, uStart: 1, uHeight: 1, face: "front" });
    expect(device(sw)?.groupId).toBeUndefined();
    expect(node(sw)).toMatchObject({ parentRef: rack, x: 150 - 120, y: 200 - 140 });
    reparent(pc, rack, { x: 150, y: 250 });
    expect(device(pc)?.rack?.uStart).toBe(2);
  });
  it("uses the device's rack units for the height", () => {
    const { rack, sw } = layout();
    s().updateDevice(sw, { formFactor: { rackUnits: 2 } });
    reparent(sw, rack, { x: 150, y: 200 });
    expect(device(sw)?.rack).toMatchObject({ uStart: 1, uHeight: 2 });
  });
  it("device into a non-rack group sets groupId and drops rack; out to the top level drops both", () => {
    const { room, rack, sw } = layout();
    reparent(sw, rack, { x: 150, y: 200 });
    reparent(sw, room, { x: 500, y: 150 });
    expect(device(sw)?.groupId).toBe(room);
    expect(device(sw)?.rack).toBeUndefined();
    expect(node(sw)).toMatchObject({ parentRef: room, x: 400, y: 50 });
    reparent(sw, null, { x: 900, y: 900 });
    expect(device(sw)?.groupId).toBeUndefined();
    expect(device(sw)?.rack).toBeUndefined();
    expect(node(sw)).toMatchObject({ x: 900, y: 900 });
    expect(node(sw)?.parentRef).toBeUndefined();
  });
  it("guest into a host: hostId, compact display, below the faceplate, host grows", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    const vm = s().addDevice(tpl("vm"), { x: 1000, y: 1000 });
    const sizes = { [hv]: { w: 300, h: 100, faceplateH: 80 }, [vm]: { w: 120, h: 50 } };
    s().commitDrag([{ id: vm, x: 0, y: 0, ax: 50, ay: 20, parent: hv }], sizes);
    expect(device(vm)?.hostId).toBe(hv);
    expect(node(vm)).toMatchObject({ parentRef: hv, display: "compact", x: 50, y: 92 });
    expect(node(hv)).toMatchObject({ width: 300, height: 92 + 50 + 12 });
  });
  it("a non-guest cannot go into a host; groups never go into devices", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    const sw = s().addDevice(tpl("switch"), { x: 400, y: 0 });
    const g = s().addGroup("room", { x: 0, y: 500 }, box());
    const d = structuredClone(doc());
    expect(reparentNode(d, sw, hv, { x: 0, y: 0 })).toBe(false);
    expect(reparentNode(d, g, hv, { x: 0, y: 0 })).toBe(false);
    expect(d).toEqual(doc());
    expect(canHost(device(hv), device(sw))).toBe(false);
    expect(canHost(device(sw), device(hv))).toBe(false);
  });
  it("a hosted device leaving its host loses hostId", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 100 }, { parentRef: hv, hostId: hv });
    const room = s().addGroup("room", { x: 800, y: 0 }, box());
    reparent(vm, room, { x: 900, y: 100 });
    expect(device(vm)?.hostId).toBeUndefined();
    expect(device(vm)?.groupId).toBe(room);
    expect(node(vm)).toMatchObject({ parentRef: room, x: 100, y: 100 });
  });
  it("group into group sets parentId; to the top level removes it; cycles are rejected", () => {
    const { room, rack } = layout();
    const zone = s().addGroup("zone", { x: 1000, y: 0 }, box(400, 280));
    reparent(zone, room, { x: 140, y: 400 });
    expect(group(zone)?.parentId).toBe(room);
    expect(node(zone)).toMatchObject({ parentRef: room, x: 40, y: 300 });
    reparent(zone, null, { x: 5, y: 5 });
    expect(group(zone)?.parentId).toBeUndefined();
    // room into its own child rack, into itself, into a deeper descendant
    const d = structuredClone(doc());
    expect(reparentNode(d, room, rack, { x: 0, y: 0 })).toBe(false);
    expect(reparentNode(d, room, room, { x: 0, y: 0 })).toBe(false);
    reparent(zone, rack, { x: 150, y: 200 });
    const d2 = structuredClone(doc());
    expect(reparentNode(d2, room, zone, { x: 0, y: 0 })).toBe(false);
    expect(d2.groups.find((g) => g.id === room)?.parentId).toBeUndefined();
  });
  it("moving a group keeps its children in place relative to it", () => {
    const { room, rack, sw } = layout();
    reparent(sw, rack, { x: 150, y: 200 });
    const before = { ...node(sw) };
    reparent(room, null, { x: 2000, y: 2000 });
    expect(node(sw)).toMatchObject({ x: before.x, y: before.y, parentRef: rack });
    expect(node(rack)).toMatchObject({ x: 20, y: 40, parentRef: room });
  });
  it("unknown refs and parents are rejected", () => {
    const { sw } = layout();
    const d = structuredClone(doc());
    expect(reparentNode(d, "nope", null, { x: 0, y: 0 })).toBe(false);
    expect(reparentNode(d, sw, "nope", { x: 0, y: 0 })).toBe(false);
  });
  it("commitDrag is ONE history entry and undo restores everything", () => {
    const { rack, sw } = layout();
    const before = doc();
    const n = past();
    s().commitDrag([{ id: sw, x: 0, y: 0, ax: 150, ay: 200, parent: rack }], {});
    expect(past()).toBe(n + 1);
    expect(device(sw)?.rack).toBeDefined();
    s().undo();
    expect(device(sw)?.rack).toBeUndefined();
    expect(node(sw)?.parentRef).toBeUndefined();
    expect(doc().devices).toEqual(before.devices);
    s().redo();
    expect(device(sw)?.rack?.groupId).toBe(rack);
  });
});

describe("addDevice into a rack", () => {
  it("mounts at the lowest free U with the device's rack units", () => {
    const rack = s().addGroup("rack", { x: 0, y: 0 }, box(280, 600));
    const a = s().addDevice(
      tpl("hypervisor"),
      { x: 10, y: 30 },
      { parentRef: rack, rackGroupId: rack },
    );
    const b = s().addDevice(
      tpl("switch"),
      { x: 10, y: 130 },
      { parentRef: rack, rackGroupId: rack },
    );
    expect(device(a)?.rack).toEqual({ groupId: rack, uStart: 1, uHeight: 2, face: "front" });
    expect(device(b)?.rack).toMatchObject({ uStart: 3, uHeight: 1 });
    expect(device(a)?.groupId).toBeUndefined();
  });
});

describe("detachFromHost", () => {
  it("removes hostId and moves the device next to the host, out of it", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 100, y: 100 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 100 }, { parentRef: hv, hostId: hv });
    s().detachFromHost(vm, { [hv]: { w: 300, h: 200 } });
    expect(device(vm)?.hostId).toBeUndefined();
    expect(node(vm)?.parentRef).toBeUndefined();
    expect(node(vm)).toMatchObject({ x: 100 + 300 + 24, y: 100 });
    const d = structuredClone(doc());
    expect(detachFromHost(d, vm)).toBe(false);
  });
  it("goes to the host's group, skipping racks", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box(1200, 800));
    const rack = s().addGroup("rack", { x: 20, y: 40 }, { ...box(600, 600), parentRef: room });
    const hv = s().addDevice(tpl("hypervisor"), { x: 10, y: 40 }, { parentRef: rack });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 100 }, { parentRef: hv, hostId: hv });
    s().detachFromHost(vm, { [hv]: { w: 300, h: 200 } });
    expect(node(vm)?.parentRef).toBe(room);
    expect(device(vm)?.groupId).toBe(room);
    expect(device(vm)?.rack).toBeUndefined();
  });
});

describe("resizeNode / growHostToFit", () => {
  it("resizeNode writes the size; resizing from the top-left keeps children in place", () => {
    const room = s().addGroup("room", { x: 100, y: 100 }, box(400, 300));
    const sw = s().addDevice(tpl("switch"), { x: 50, y: 60 }, { parentRef: room });
    s().resizeNode(room, { width: 500, height: 350, x: 60, y: 80 });
    expect(node(room)).toMatchObject({ x: 60, y: 80, width: 500, height: 350 });
    expect(node(sw)).toMatchObject({ x: 90, y: 80 }); // absolute (150, 160) unchanged
    const n = past();
    s().resizeNode(room, { width: 500, height: 350 });
    expect(past()).toBe(n); // no change, no history entry
    expect(resizeNode(structuredClone(doc()), "nope", { width: 1, height: 1 })).toBe(false);
  });
  it("growHostToFit grows to contain children + pad and never shrinks", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 }, {});
    s().addDevice(tpl("vm"), { x: 400, y: 150 }, { parentRef: hv, hostId: hv });
    const d = structuredClone(doc());
    const sizes = { [hv]: { w: 300, h: 100 } };
    expect(growHostToFit(d, hv, { ...sizes, [d.devices[1]?.id ?? ""]: { w: 120, h: 50 } })).toBe(
      true,
    );
    const host = d.views[0].nodes.find((n) => n.ref === hv);
    expect(host).toMatchObject({ width: 400 + 120 + 12, height: 150 + 50 + 12 });
    expect(growHostToFit(d, hv, sizes)).toBe(false);
  });
});

describe("homelab by hand semantics", () => {
  it("a rack placement written by reparent has no SEM errors in a valid layout", () => {
    const d = homelab();
    store = createEditorStore(d);
    expect(validateSemantics(doc()).filter((p) => p.severity === "error")).toEqual([]);
    // take the NAS out of the rack and back in: the rack ends up consistent and valid
    const rack = "rack-a";
    const nasId = "nas";
    expect(device(nasId)).toBeDefined();
    s().commitDrag([{ id: nasId, x: 0, y: 0, ax: 5000, ay: 5000, parent: null }], {});
    expect(device(nasId)?.rack).toBeUndefined();
    s().commitDrag([{ id: nasId, x: 0, y: 0, ax: 800, ay: 300, parent: rack }], {});
    expect(device(nasId)?.rack?.groupId).toBe(rack);
    expect(validateSemantics(doc()).filter((p) => p.severity === "error")).toEqual([]);
  });
});

describe("selection with groups", () => {
  it("select / selectAll / clear / delete / sync handle groups", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box());
    const sw = s().addDevice(tpl("switch"), { x: 900, y: 0 });
    s().select({ groupIds: [room] });
    expect(s().ui.selection.groupIds).toEqual([room]);
    expect(s().flow.nodes.find((n) => n.id === room)?.selected).toBe(true);
    s().select({ deviceIds: [sw], groupIds: [] });
    expect(s().flow.nodes.find((n) => n.id === room)?.selected).toBe(false);
    s().selectAll();
    expect(s().ui.selection.groupIds).toEqual([room]);
    expect(s().ui.selection.deviceIds).toEqual([sw]);
    s().deleteSelection();
    expect(doc().groups).toHaveLength(0);
    expect(doc().devices).toHaveLength(0);
    s().undo();
    expect(s().ui.selection.groupIds).toEqual([]); // gone entities left the selection; undo restores entities, not selection
    s().select({ groupIds: [room] });
    s().removeGroups([room]);
    expect(s().ui.selection.groupIds).toEqual([]);
    s().clearSelection();
    expect(s().ui.selection).toEqual({
      deviceIds: [],
      linkIds: [],
      logicalLinkIds: [],
      groupIds: [],
    });
  });
  it("selectProblem selects a rack named by SEM105 and focuses it", () => {
    const rack = s().addGroup("rack", { x: 0, y: 0 }, box());
    s().selectProblem({ entityIds: [rack] });
    expect(s().ui.selection.groupIds).toEqual([rack]);
    expect(s().ui.focusRequest?.groupIds).toEqual([rack]);
  });
  it("cancelDetach puts a dragged node back; confirmDetach commits", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 100 }, { parentRef: hv, hostId: hv });
    const moves = [{ id: vm, x: 900, y: 900, ax: 900, ay: 900, parent: null, leavesHost: hv }];
    s().requestDetach(moves, {});
    expect(s().ui.pendingDetach?.moves).toHaveLength(1);
    s().cancelDetach();
    expect(s().ui.pendingDetach).toBeNull();
    expect(device(vm)?.hostId).toBe(hv);
    s().requestDetach(moves, {});
    s().confirmDetach();
    expect(device(vm)?.hostId).toBeUndefined();
    expect(node(vm)).toMatchObject({ x: 900, y: 900 });
    s().undo();
    expect(device(vm)?.hostId).toBe(hv);
  });
});

describe("addGroup op directly", () => {
  it("never keeps a stale parentId", () => {
    const d = createDocument("T");
    addGroup(d, { id: "g", kind: "zone", name: "g", parentId: "ghost" }, { x: 0, y: 0 }, box());
    expect(d.groups[0]?.parentId).toBeUndefined();
  });
});

describe("changeGroupKind", () => {
  it("rack to room: members get groupId, rack and heightU are dropped", () => {
    const rack = s().addGroup("rack", { x: 0, y: 0 }, box(280, 600));
    const sw = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: rack, rackGroupId: rack },
    );
    s().changeGroupKind(rack, "room");
    expect(group(rack)).toMatchObject({ kind: "room" });
    expect(group(rack)?.heightU).toBeUndefined();
    expect(device(sw)?.rack).toBeUndefined();
    expect(device(sw)?.groupId).toBe(rack);
    expect(node(sw)?.parentRef).toBe(rack);
  });
  it("room to rack: members get slots from the lowest free U, groupId is dropped", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box(480, 320));
    const a = s().addDevice(
      tpl("hypervisor"),
      { x: 10, y: 40 },
      { parentRef: room, groupId: room },
    );
    const b = s().addDevice(tpl("switch"), { x: 10, y: 140 }, { parentRef: room, groupId: room });
    s().changeGroupKind(room, "rack");
    expect(device(a)).toMatchObject({ rack: { groupId: room, uStart: 1, uHeight: 2 } });
    expect(device(b)?.rack).toMatchObject({ uStart: 3, uHeight: 1 });
    expect(device(a)?.groupId).toBeUndefined();
    s().undo();
    expect(group(room)?.kind).toBe("room");
    expect(device(a)?.groupId).toBe(room);
  });
  it("rack and groupId stay exclusive", () => {
    const rack = s().addGroup("rack", { x: 0, y: 0 }, box(280, 600));
    s().addDevice(tpl("switch"), { x: 10, y: 40 }, { parentRef: rack, rackGroupId: rack });
    s().changeGroupKind(rack, "zone");
    s().changeGroupKind(rack, "rack");
    for (const d of doc().devices)
      expect(d.rack !== undefined && d.groupId !== undefined).toBe(false);
  });
});

describe("setDeviceGroup / setDeviceRack", () => {
  function two() {
    const room = s().addGroup("room", { x: 100, y: 100 }, box(480, 320));
    const rack = s().addGroup("rack", { x: 700, y: 100 }, box(280, 600));
    const sw = s().addDevice(tpl("switch"), { x: 300, y: 400 });
    return { room, rack, sw };
  }
  it("a group edit clears rack, moves the node, keeps the absolute position", () => {
    const { room, rack, sw } = two();
    s().setDeviceRack(sw, { groupId: rack });
    expect(node(sw)).toMatchObject({ parentRef: rack, x: 300 - 700, y: 400 - 100 });
    s().setDeviceGroup(sw, room);
    expect(device(sw)?.rack).toBeUndefined();
    expect(device(sw)?.groupId).toBe(room);
    expect(node(sw)).toMatchObject({ parentRef: room, x: 200, y: 300 });
    s().setDeviceGroup(sw, null);
    expect(device(sw)?.groupId).toBeUndefined();
    expect(node(sw)).toMatchObject({ x: 300, y: 400 });
    expect(node(sw)?.parentRef).toBeUndefined();
  });
  it("a rack edit clears groupId, uses the form values and is one history entry", () => {
    const { room, rack, sw } = two();
    s().setDeviceGroup(sw, room);
    const n = past();
    s().setDeviceRack(sw, { groupId: rack, uStart: 5, uHeight: 2, face: "rear" });
    expect(past()).toBe(n + 1);
    expect(device(sw)?.groupId).toBeUndefined();
    expect(device(sw)?.rack).toEqual({ groupId: rack, uStart: 5, uHeight: 2, face: "rear" });
    expect(node(sw)?.parentRef).toBe(rack);
    s().setDeviceRack(sw, { uStart: 7 });
    expect(device(sw)?.rack?.uStart).toBe(7);
    s().setDeviceRack(sw, { uStart: 7 });
    expect(past()).toBe(n + 2); // unchanged: no entry
    s().setDeviceRack(sw, { uStart: 0 });
    expect(device(sw)?.rack?.uStart).toBe(7);
    s().setDeviceRack(sw, { groupId: null });
    expect(device(sw)?.rack).toBeUndefined();
    expect(node(sw)?.parentRef).toBeUndefined();
  });
  it("a group without a view node: groupId only; a node in another group goes top level", () => {
    const { room, sw } = two();
    s().setDeviceGroup(sw, room);
    const d = structuredClone(doc());
    d.groups.push({ id: "ghost", kind: "room", name: "ghost" });
    expect(setDeviceGroupOp(d, sw, "ghost")).toBe(true);
    expect(d.devices.find((x) => x.id === sw)?.groupId).toBe("ghost");
    const nd = d.views[0].nodes.find((x) => x.ref === sw);
    expect(nd?.parentRef).toBeUndefined();
    expect(nd).toMatchObject({ x: 300, y: 400 });
  });
  it("hosted devices are refused and rack groups are not plain groups", () => {
    const { rack, room } = two();
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 900 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 100 }, { parentRef: hv, hostId: hv });
    const before = doc();
    s().setDeviceGroup(vm, room);
    s().setDeviceRack(vm, { groupId: rack });
    expect(doc()).toBe(before);
    const d = structuredClone(doc());
    expect(setDeviceGroupOp(d, hv, rack)).toBe(false);
  });
});

describe("duplicateDevices keeps rack membership", () => {
  it("the copy gets the next free slot in the same rack and stays in the rack node", () => {
    const rack = s().addGroup("rack", { x: 0, y: 0 }, box(280, 600));
    const sw = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: rack, rackGroupId: rack },
    );
    const [copy] = s().duplicateDevices([sw]);
    expect(device(copy ?? "")?.rack).toEqual({
      groupId: rack,
      uStart: 2,
      uHeight: 1,
      face: "front",
    });
    expect(device(copy ?? "")?.groupId).toBeUndefined();
    expect(node(copy ?? "")?.parentRef).toBe(rack);
  });
});

describe("removing a rack hands members to the surviving ancestor", () => {
  it("members get groupId = nearest surviving group; none when top level", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box(480, 320));
    const rack = s().addGroup("rack", { x: 10, y: 40 }, { ...box(280, 600), parentRef: room });
    const sw = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: rack, rackGroupId: rack },
    );
    s().removeGroups([rack]);
    expect(device(sw)?.rack).toBeUndefined();
    expect(device(sw)?.groupId).toBe(room);
    expect(node(sw)?.parentRef).toBe(room);
    const top = s().addGroup("rack", { x: 900, y: 0 }, box(280, 600));
    const sw2 = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: top, rackGroupId: top },
    );
    s().removeGroups([top]);
    expect(device(sw2)?.groupId).toBeUndefined();
  });
});

describe("detachFromHost falls back to the top level", () => {
  it("removes hostId even when the computed target cannot take the device", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 100, y: 100 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 100 }, { parentRef: hv, hostId: hv });
    const d = structuredClone(doc());
    // the host's parent node is a group that is gone from the document: target is invalid
    const hostNode = d.views[0].nodes.find((n) => n.ref === hv);
    if (hostNode) hostNode.parentRef = "vanished";
    expect(detachFromHost(d, vm, { [hv]: { w: 300, h: 200 } })).toBe(true);
    expect(d.devices.find((x) => x.id === vm)?.hostId).toBeUndefined();
    expect(d.views[0].nodes.find((n) => n.ref === vm)?.parentRef).toBeUndefined();
  });
});

describe("pending dialogs", () => {
  const moves = (vm: string, hv: string) => [
    { id: vm, x: 900, y: 900, ax: 900, ay: 900, parent: null, leavesHost: hv },
  ];
  it("undo, redo and loadDocument drop pending detach / logical dialogs", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 100 }, { parentRef: hv, hostId: hv });
    s().requestDetach(moves(vm, hv), {});
    s().requestLogical({ a: hv, b: vm });
    s().undo();
    expect(s().ui.pendingDetach).toBeNull();
    expect(s().ui.pendingLogical).toBeNull();
    s().requestDetach(moves(vm, hv), {});
    s().redo();
    expect(s().ui.pendingDetach).toBeNull();
    s().requestLogical({ a: hv, b: vm });
    s().loadDocument(createDocument("N"));
    expect(s().ui.pendingLogical).toBeNull();
  });
  it("commitDrag resumes history even when the commit throws, and resyncs the flow", () => {
    const hv = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    store.temporal.getState().pause();
    expect(() =>
      s().commitDrag([{ id: hv, x: 5, y: 5, ax: 5, ay: 5, parent: "bad\u0000" }], {}),
    ).not.toThrow();
    expect(store.temporal.getState().isTracking).toBe(true);
  });
});
