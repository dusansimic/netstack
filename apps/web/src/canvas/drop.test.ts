import { getTemplate } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import { createDocument, type DeviceCategory } from "@netstack/format";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "@/store/editor-store";
import {
  type DropNode,
  dropNodesFrom,
  findDropContainer,
  planDragEnd,
  planDrop,
  planGroupDrop,
  sizesFrom,
} from "./drop";

const device = (
  id: string,
  category: DeviceCategory,
  x: number,
  y: number,
  w = 300,
  h = 100,
  extra: Partial<DropNode> = {},
): DropNode => ({
  id,
  type: "device",
  category,
  x,
  y,
  rx: x,
  ry: y,
  w,
  h,
  faceplateH: 80,
  ...extra,
});
const group = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<DropNode> = {},
): DropNode => ({
  id,
  type: "group",
  x,
  y,
  rx: x,
  ry: y,
  w,
  h,
  faceplateH: 28,
  ...extra,
});
const SIZE = { w: 120, h: 50 };

describe("planDrop", () => {
  it("places freely (snapped to the grid) when nothing is hit", () => {
    expect(planDrop([device("h", "hypervisor", 0, 0)], "vm", SIZE, { x: 1000, y: 1003 })).toEqual({
      position: { x: 1000, y: 1000 },
      opts: {},
    });
  });

  it("hosts a vm / container dropped on a hypervisor or server", () => {
    for (const category of ["vm", "container"] as const) {
      for (const host of ["hypervisor", "server"] as const) {
        const plan = planDrop([device("h", host, 100, 100)], category, SIZE, { x: 160, y: 200 });
        expect(plan.opts).toMatchObject({ display: "compact", parentRef: "h", hostId: "h" });
        // relative to the host; below its 80 px faceplate
        expect(plan.position).toEqual({ x: 64, y: 104 });
      }
    }
  });

  it("keeps guests below the faceplate and inside the host, and grows the host to fit", () => {
    const plan = planDrop([device("h", "hypervisor", 100, 100)], "vm", SIZE, { x: 101, y: 101 });
    expect(plan.position).toEqual({ x: 12, y: 92 }); // 80 faceplate + 12 pad
    expect(plan.opts.resizeParent).toEqual({ ref: "h", width: 300, height: 92 + 50 + 12 });
    const wide = planDrop([device("h", "hypervisor", 0, 0, 150, 200)], "vm", SIZE, {
      x: 100,
      y: 120,
    });
    expect(wide.opts.resizeParent?.width).toBe(wide.position.x + 120 + 12);
  });

  it("does not host other categories or put guests on other devices", () => {
    expect(planDrop([device("h", "hypervisor", 0, 0)], "pc", SIZE, { x: 50, y: 50 }).opts).toEqual(
      {},
    );
    expect(planDrop([device("sw", "switch-l2", 0, 0)], "vm", SIZE, { x: 50, y: 50 }).opts).toEqual(
      {},
    );
    expect(planDrop([device("n", "nas", 0, 0)], "container", SIZE, { x: 50, y: 50 }).opts).toEqual(
      {},
    );
  });

  it("any device dropped on a group becomes its child with groupId", () => {
    const plan = planDrop([group("g", 200, 200, 400, 300)], "switch-l2", SIZE, { x: 300, y: 320 });
    expect(plan).toEqual({ position: { x: 104, y: 120 }, opts: { parentRef: "g", groupId: "g" } });
  });

  it("a device dropped on a rack gets a rack placement instead of a groupId", () => {
    const rack = group("r", 200, 200, 280, 600, { kind: "rack" });
    const plan = planDrop([rack], "switch-l2", SIZE, { x: 300, y: 320 });
    expect(plan.opts).toEqual({ parentRef: "r", rackGroupId: "r" });
  });

  it("keeps clear of the group label and picks the innermost group", () => {
    const outer = group("outer", 0, 0, 1000, 800);
    const inner = group("inner", 100, 100, 300, 300);
    const plan = planDrop([outer, inner], "pc", SIZE, { x: 110, y: 105 });
    expect(plan.opts).toMatchObject({ parentRef: "inner", groupId: "inner" });
    expect(plan.position).toEqual({ x: 8, y: 28 });
  });

  it("a host inside a group wins for guests; the group wins for everything else", () => {
    const nodes = [group("g", 0, 0, 800, 600), device("h", "hypervisor", 100, 100)];
    expect(planDrop(nodes, "vm", SIZE, { x: 150, y: 150 }).opts.hostId).toBe("h");
    expect(planDrop(nodes, "pc", SIZE, { x: 150, y: 150 }).opts).toMatchObject({ groupId: "g" });
  });
});

describe("dropNodesFrom", () => {
  it("computes absolute rectangles through parents and flags groups and devices", () => {
    const store = createEditorStore(createDocument("T"));
    const s = store.getState();
    const hv = s.addDevice(getTemplate("generic/hypervisor") as DeviceType, { x: 100, y: 200 });
    const vm = s.addDevice(
      getTemplate("generic/vm") as DeviceType,
      { x: 20, y: 120 },
      { hostId: hv, parentRef: hv },
    );
    const nodes = dropNodesFrom(store.getState().flow.nodes);
    const host = nodes.find((n) => n.id === hv);
    const guest = nodes.find((n) => n.id === vm);
    expect(host).toMatchObject({ type: "device", category: "hypervisor", x: 100, y: 200 });
    expect(guest).toMatchObject({ type: "device", category: "vm", x: 120, y: 320 });
    expect(host?.w).toBeGreaterThan(0);
    expect(host?.faceplateH).toBeGreaterThan(0);
  });
});

describe("planGroupDrop", () => {
  it("places freely (snapped) when no group is under the pointer", () => {
    expect(planGroupDrop([device("d", "pc", 0, 0)], { x: 503, y: 99 })).toEqual({
      position: { x: 504, y: 96 },
    });
  });
  it("nests in the innermost group, below its label, relative to it", () => {
    const nodes = [group("outer", 0, 0, 1000, 800), group("inner", 100, 100, 300, 300)];
    expect(planGroupDrop(nodes, { x: 110, y: 105 })).toEqual({
      position: { x: 8, y: 28 },
      parentRef: "inner",
    });
    expect(planGroupDrop(nodes, { x: 700, y: 600 }).parentRef).toBe("outer");
  });
});

describe("findDropContainer", () => {
  const room = group("room", 0, 0, 1000, 800);
  const rack = group("rack", 100, 100, 280, 600, { parentId: "room", rx: 100, ry: 100 });
  const at = (id: string, x: number, y: number, extra: Partial<DropNode> = {}) =>
    device(id, "switch-l2", x, y, 100, 40, extra);

  it("picks the innermost group under the center of the dragged node", () => {
    const sw = at("sw", 150, 150);
    expect(findDropContainer([room, rack, sw], "sw")).toBe("rack");
    expect(findDropContainer([room, rack, at("sw", 600, 150)], "sw")).toBe("room");
    expect(findDropContainer([room, rack, at("sw", 1200, 150)], "sw")).toBeNull();
  });
  it("uses the center, not the corner", () => {
    // corner in the rack, center outside
    expect(findDropContainer([room, rack, at("sw", 350, 150)], "sw")).toBe("room");
  });
  it("never picks the node itself or its descendants (group into own child)", () => {
    const child = group("child", 120, 140, 100, 100, { parentId: "rack" });
    expect(findDropContainer([room, rack, child], "rack")).toBe("room");
    expect(findDropContainer([room, rack, child], "room")).toBeNull();
  });
  it("hosts only accept guests (vm / container) and already hosted devices", () => {
    const host = device("h", "hypervisor", 0, 0, 400, 300);
    const vm = device("vm", "vm", 50, 100, 100, 40);
    expect(findDropContainer([host, vm], "vm")).toBe("h");
    expect(findDropContainer([host, at("sw", 50, 100)], "sw")).toBeNull();
    const hosted = at("sw", 50, 100, { hostId: "x" });
    expect(findDropContainer([host, hosted], "sw")).toBe("h");
    // groups never go into devices
    expect(findDropContainer([host, group("g", 10, 100, 100, 100)], "g")).toBeNull();
  });
  it("a host inside a group wins over the group for guests", () => {
    const host = device("h", "hypervisor", 100, 100, 400, 300, { parentId: "room" });
    const vm = device("vm", "container", 150, 200, 100, 40);
    expect(findDropContainer([room, host, vm], "vm")).toBe("h");
  });
});

describe("planDragEnd", () => {
  const room = group("room", 0, 0, 1000, 800);
  it("reports a container change only when it differs from the current parent", () => {
    const inRoom = device("a", "pc", 100, 100, 100, 40, { parentId: "room" });
    const out = device("b", "pc", 2000, 100, 100, 40);
    const moves = planDragEnd([room, inRoom, out], ["a", "b"]);
    expect(moves[0]).toEqual({ id: "a", x: 100, y: 100, ax: 100, ay: 100 });
    expect(moves[1]).toEqual({ id: "b", x: 2000, y: 100, ax: 2000, ay: 100 });
    const dropped = device("c", "pc", 100, 100, 100, 40);
    expect(planDragEnd([room, dropped], ["c"])[0]).toMatchObject({ parent: "room" });
    const left = device("d", "pc", 3000, 0, 100, 40, { parentId: "room", rx: 3000 });
    expect(planDragEnd([room, left], ["d"])[0]).toMatchObject({ parent: null });
  });
  it("flags guests leaving their host and skips children of dragged nodes", () => {
    const host = device("h", "hypervisor", 0, 0, 400, 300);
    const vm = device("vm", "vm", 1000, 1000, 100, 40, {
      parentId: "h",
      hostId: "h",
      rx: 1000,
      ry: 1000,
    });
    expect(planDragEnd([host, vm], ["vm"])[0]).toMatchObject({ parent: null, leavesHost: "h" });
    const stay = device("vm", "vm", 50, 100, 100, 40, { parentId: "h", hostId: "h" });
    expect(planDragEnd([host, stay], ["vm"])[0]?.parent).toBeUndefined();
    const child = device("c", "pc", 10, 10, 50, 50, { parentId: "room" });
    expect(planDragEnd([room, child], ["room", "c"]).map((m) => m.id)).toEqual(["room"]);
  });
  it("sizesFrom maps ids to sizes", () => {
    expect(sizesFrom([device("a", "pc", 0, 0, 10, 20)]).a).toEqual({
      w: 10,
      h: 20,
      faceplateH: 80,
    });
  });
});
