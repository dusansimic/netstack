import { getTemplate } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import { createDocument, type DeviceCategory } from "@netstack/format";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "@/store/editor-store";
import { type DropNode, dropNodesFrom, planDrop } from "./drop";

const device = (
  id: string,
  category: DeviceCategory,
  x: number,
  y: number,
  w = 300,
  h = 100,
): DropNode => ({
  id,
  type: "device",
  category,
  x,
  y,
  w,
  h,
  faceplateH: 80,
});
const group = (id: string, x: number, y: number, w: number, h: number): DropNode => ({
  id,
  type: "group",
  x,
  y,
  w,
  h,
  faceplateH: 28,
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
