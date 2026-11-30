import "fake-indexeddb/auto";
import { getTemplate } from "@netstack/catalog";
import { createDocument, type DeviceType } from "@netstack/format";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorStore, type EditorStore } from "@/store/editor-store";
import { contentChanged, fileStore, resetFileState } from "./file-state";
import { attachPersistence, type PersistenceSession, shouldWarnOnUnload } from "./session";
import { listRecent, loadWorkingCopy, removeRecent } from "./working-copy";

const SWITCH = getTemplate("generic/switch-8-rj45") as DeviceType;

let store: EditorStore;
let session: PersistenceSession;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  for (const e of await listRecent()) await removeRecent(e.id);
  resetFileState();
  store = createEditorStore(createDocument("Test"));
  session = attachPersistence(store, { delayMs: 1000 });
});
afterEach(() => {
  session.dispose();
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(1100);
const file = () => fileStore.getState();

describe("dirty tracking", () => {
  it("a fresh document is clean and an edit makes it dirty", () => {
    expect(file().dirty).toBe(false);
    store.getState().addDevice(SWITCH, { x: 0, y: 0 });
    expect(file().dirty).toBe(true);
    expect(file().touched).toBe(true);
  });

  it("loading does not mark dirty", async () => {
    await session.load(createDocument("Other"), { fileName: "o.netstack.json", touched: true });
    expect(file().dirty).toBe(false);
    expect(file().fileName).toBe("o.netstack.json");
  });

  it("viewport changes are not content", async () => {
    await session.load(createDocument("Other"), { touched: true });
    store.getState().setViewport({ x: 10, y: 20, zoom: 2 });
    expect(file().dirty).toBe(false);
    expect(file().autosave).toBe("idle");
  });

  it("stampSaved does not mark dirty", async () => {
    await session.load(createDocument("Other"), { touched: true });
    store.getState().stampSaved("2030-01-01T00:00:00.000Z");
    expect(file().dirty).toBe(false);
  });

  it("contentChanged ignores updatedAt and the viewport only", () => {
    const a = createDocument("X");
    const b = { ...a, document: { ...a.document, updatedAt: "2031-01-01T00:00:00.000Z" } };
    expect(contentChanged(a, b)).toBe(false);
    const viewA = a.views[0];
    if (!viewA) throw new Error("no view");
    const c = {
      ...a,
      views: [
        { ...viewA, viewport: { x: 1, y: 1, zoom: 1 } },
        ...a.views.slice(1),
      ] as typeof a.views,
    };
    expect(contentChanged(a, c)).toBe(false);
    expect(contentChanged(a, { ...a, document: { ...a.document, name: "Y" } })).toBe(true);
    expect(contentChanged(a, { ...a, devices: [] })).toBe(true);
  });
});

describe("autosave", () => {
  it("debounces and writes the working copy and recent entry", async () => {
    store.getState().addDevice(SWITCH, { x: 0, y: 0 });
    expect(file().autosave).toBe("pending");
    await vi.advanceTimersByTimeAsync(500);
    store.getState().addDevice(SWITCH, { x: 100, y: 0 });
    await vi.advanceTimersByTimeAsync(600);
    expect(await listRecent()).toEqual([]); // timer restarted by the second edit
    await settle();
    const id = store.getState().doc.document.id;
    const saved = await loadWorkingCopy(id);
    expect(saved?.doc.devices).toHaveLength(2);
    expect(saved?.meta.dirty).toBe(true);
    expect(file().autosave).toBe("saved");
  });

  it("does not persist an untouched new document, not even for viewport moves", async () => {
    store.getState().setViewport({ x: 1, y: 2, zoom: 1 });
    await settle();
    expect(await listRecent()).toEqual([]);
  });

  it("never persists examples", async () => {
    const example = createDocument("Example");
    example.document.id = "example-home";
    await session.load(example);
    store.getState().addDevice(SWITCH, { x: 0, y: 0 });
    await settle();
    expect(await listRecent()).toEqual([]);
  });

  it("flush writes immediately", async () => {
    store.getState().addDevice(SWITCH, { x: 0, y: 0 });
    await session.flush();
    expect(await listRecent()).toHaveLength(1);
  });

  it("switching documents flushes the previous one first", async () => {
    const first = store.getState().doc.document.id;
    store.getState().addDevice(SWITCH, { x: 0, y: 0 });
    await session.load(createDocument("Next"));
    expect((await loadWorkingCopy(first))?.doc.devices).toHaveLength(1);
    expect(file().dirty).toBe(false);
  });

  it("removing the open document's copy replaces it with a blank one", async () => {
    store.getState().addDevice(SWITCH, { x: 0, y: 0 });
    await session.flush();
    const id = store.getState().doc.document.id;
    await removeRecent(id);
    expect(store.getState().doc.document.id).not.toBe(id);
    expect(store.getState().doc.devices).toHaveLength(0);
    await settle();
    expect(await listRecent()).toEqual([]);
  });
});

describe("shouldWarnOnUnload", () => {
  it("warns for unsaved work without a file handle or with a pending write", () => {
    expect(shouldWarnOnUnload({ dirty: true, handle: undefined, autosave: "saved" })).toBe(true);
    expect(shouldWarnOnUnload({ dirty: true, handle: {} as never, autosave: "saved" })).toBe(false);
    expect(shouldWarnOnUnload({ dirty: false, handle: undefined, autosave: "pending" })).toBe(true);
    expect(shouldWarnOnUnload({ dirty: false, handle: undefined, autosave: "idle" })).toBe(false);
  });
});
