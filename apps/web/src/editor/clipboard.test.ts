import { getTemplate } from "@netstack/catalog";
import { createDocument, type DeviceType } from "@netstack/format";
import { beforeEach, describe, expect, it } from "vitest";
import { editorStore } from "@/store";
import { copySelection, pasteResolved, resetClipboard, resolvePaste } from "./clipboard";

const s = () => editorStore.getState();
const SWITCH = getTemplate("generic/switch") as DeviceType;

beforeEach(() => {
  resetClipboard();
  s().loadDocument(createDocument("T"));
});

function selectNewSwitch() {
  const id = s().addDevice(SWITCH, { x: 16, y: 24 });
  s().select({ deviceIds: [id], linkIds: [], logicalLinkIds: [], groupIds: [] });
  return id;
}
const pos = (ref: string) => s().doc.views[0].nodes.find((n) => n.ref === ref);

describe("editor clipboard", () => {
  it("copying nothing reports false and keeps the clipboard", () => {
    expect(copySelection()).toBe(false);
    expect(resolvePaste(undefined)).toBeNull();
  });

  it("falls back to the in-memory copy when the system clipboard is unreadable or empty", () => {
    selectNewSwitch();
    expect(copySelection()).toBe(true);
    expect(resolvePaste(undefined)?.fragment.devices).toHaveLength(1);
    expect(resolvePaste("")?.fragment.devices).toHaveLength(1);
    expect(resolvePaste("some other text")?.fragment.devices).toHaveLength(1);
  });

  it("repeated in-place pastes step 40 px so copies do not stack", () => {
    selectNewSwitch();
    copySelection();
    const resolved = resolvePaste(undefined);
    if (!resolved) throw new Error("nothing to paste");
    pasteResolved(resolved);
    pasteResolved(resolved);
    const refs = s()
      .doc.devices.slice(1)
      .map((d) => pos(d.id));
    expect(refs[0]).toMatchObject({ x: 56, y: 64 });
    expect(refs[1]).toMatchObject({ x: 96, y: 104 });
  });

  it("cut returns to the original place first, then moves on", () => {
    selectNewSwitch();
    copySelection({ cut: true });
    expect(s().doc.devices).toHaveLength(0);
    const resolved = resolvePaste(undefined);
    if (!resolved) throw new Error("nothing to paste");
    pasteResolved(resolved);
    pasteResolved(resolved);
    expect(pos(s().doc.devices[0]?.id ?? "")).toMatchObject({ x: 16, y: 24 });
    expect(pos(s().doc.devices[1]?.id ?? "")).toMatchObject({ x: 56, y: 64 });
  });

  it("pasting at the same pointer position steps down-right", () => {
    selectNewSwitch();
    copySelection();
    const resolved = resolvePaste(undefined);
    if (!resolved) throw new Error("nothing to paste");
    pasteResolved(resolved, { x: 400, y: 400 });
    pasteResolved(resolved, { x: 400, y: 400 });
    pasteResolved(resolved, { x: 800, y: 400 });
    const p = s()
      .doc.devices.slice(1)
      .map((d) => pos(d.id));
    expect(p[0]).toMatchObject({ x: 400, y: 400 });
    expect(p[1]).toMatchObject({ x: 440, y: 440 });
    expect(p[2]).toMatchObject({ x: 800, y: 400 });
  });
});
