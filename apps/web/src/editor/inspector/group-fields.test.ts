import type { Group } from "@netstack/format";
import { createDevice } from "@netstack/format";
import { describe, expect, it } from "vitest";
import {
  descendantGroupIds,
  groupContents,
  groupNamePatch,
  groupTextPatch,
  heightUPatch,
  validateHeightU,
} from "./group-fields";

const rack: Group = { id: "r1", kind: "rack", name: "rack-1", heightU: 4 };

describe("group patches", () => {
  it("rejects empty and unchanged names", () => {
    expect(groupNamePatch(rack, "  ")).toBeNull();
    expect(groupNamePatch(rack, "rack-1")).toBeNull();
    expect(groupNamePatch(rack, " core ")).toEqual({ name: "core" });
  });
  it("changes address and notes (empty removes the key)", () => {
    expect(groupTextPatch({ ...rack, address: "x" }, "address", "")).toEqual({
      address: undefined,
    });
    expect(groupTextPatch(rack, "notes", "n")).toEqual({ notes: "n" });
    expect(groupTextPatch(rack, "notes", "")).toBeNull();
  });
  it("validates heightU", () => {
    expect(validateHeightU("")).toBeUndefined();
    expect(validateHeightU("12")).toBeUndefined();
    expect(validateHeightU("0")).toBeDefined();
    expect(validateHeightU("1.5")).toBeDefined();
    expect(heightUPatch(rack, "6")).toEqual({ heightU: 6 });
    expect(heightUPatch(rack, "4")).toBeNull();
    expect(heightUPatch(rack, "x")).toBeNull();
    expect(heightUPatch(rack, "")).toEqual({ heightU: undefined });
  });
});

describe("group structure", () => {
  const groups: Group[] = [
    { id: "a", kind: "site", name: "a" },
    { id: "b", kind: "room", name: "b", parentId: "a" },
    { id: "c", kind: "rack", name: "c", parentId: "b" },
  ];
  it("lists descendants", () => {
    expect([...descendantGroupIds({ groups }, "a")].sort()).toEqual(["b", "c"]);
    expect([...descendantGroupIds({ groups }, "c")]).toEqual([]);
  });
  it("counts direct contents (groupId and rack)", () => {
    const d1 = createDevice({ name: "x", category: "pc", groupId: "b" });
    const d2 = createDevice({
      name: "y",
      category: "pc",
      rack: { groupId: "b", uStart: 1, uHeight: 1, face: "front" },
    });
    expect(groupContents({ groups, devices: [d1, d2] }, "b")).toEqual({ devices: 2, groups: 1 });
  });
});
