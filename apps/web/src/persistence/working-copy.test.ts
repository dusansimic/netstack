import "fake-indexeddb/auto";
import { createDocument } from "@netstack/format";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getHandle,
  listRecent,
  loadWorkingCopy,
  onWorkingCopyRemoved,
  RECENT_LIMIT,
  removeRecent,
  saveWorkingCopy,
  setHandle,
  upsertRecent,
} from "./working-copy";

const doc = (name: string) => createDocument(name);

beforeEach(async () => {
  for (const e of await listRecent()) await removeRecent(e.id);
});

describe("working copies", () => {
  it("round-trips a document with its metadata", async () => {
    const d = doc("Lab");
    await saveWorkingCopy(d, { fileName: "lab.netstack.json", dirty: true });
    const loaded = await loadWorkingCopy(d.document.id);
    expect(loaded?.doc).toEqual(d);
    expect(loaded?.meta).toMatchObject({
      id: d.document.id,
      name: "Lab",
      fileName: "lab.netstack.json",
      dirty: true,
    });
  });

  it("returns undefined for unknown ids and for corrupt data", async () => {
    expect(await loadWorkingCopy("nope")).toBeUndefined();
    const d = doc("Bad");
    await saveWorkingCopy({ ...d, formatVersion: 3 } as never, { dirty: false });
    expect(await loadWorkingCopy(d.document.id)).toBeUndefined();
  });

  it("lists newest first and moves a re-saved document to the top", async () => {
    const a = doc("A");
    const b = doc("B");
    await saveWorkingCopy(a, { dirty: false });
    await saveWorkingCopy(b, { dirty: false });
    expect((await listRecent()).map((e) => e.name)).toEqual(["B", "A"]);
    await saveWorkingCopy({ ...a, document: { ...a.document, name: "A2" } }, { dirty: true });
    const list = await listRecent();
    expect(list.map((e) => e.name)).toEqual(["A2", "B"]);
    expect(list[0]?.dirty).toBe(true);
  });

  it("removeRecent deletes the copy, the handle and the row, and notifies", async () => {
    const d = doc("Gone");
    await saveWorkingCopy(d, { dirty: false });
    await setHandle(d.document.id, { name: "x" } as never);
    const listener = vi.fn();
    const off = onWorkingCopyRemoved(listener);
    await removeRecent(d.document.id);
    off();
    expect(await loadWorkingCopy(d.document.id)).toBeUndefined();
    expect(await getHandle(d.document.id)).toBeUndefined();
    expect(await listRecent()).toEqual([]);
    expect(listener).toHaveBeenCalledWith(d.document.id);
  });

  it("stores and clears handles", async () => {
    await setHandle("h", { kind: "file", name: "f.json" } as never);
    expect(await getHandle("h")).toMatchObject({ name: "f.json" });
    await setHandle("h", undefined);
    expect(await getHandle("h")).toBeUndefined();
  });
});

describe("upsertRecent", () => {
  it("caps the list", () => {
    let list: ReturnType<typeof upsertRecent> = [];
    for (let i = 0; i < RECENT_LIMIT + 5; i++) {
      list = upsertRecent(list, { id: String(i), name: "n", updatedAt: "", dirty: false });
    }
    expect(list).toHaveLength(RECENT_LIMIT);
    expect(list[0]?.id).toBe(String(RECENT_LIMIT + 4));
  });
});
