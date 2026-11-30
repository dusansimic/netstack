import { describe, expect, it } from "vitest";
import { isTypingTarget, type ShortcutEvent, shortcutFor, shortcutsBlocked } from "./shortcuts";

const ev = (key: string, over: Partial<ShortcutEvent> = {}): ShortcutEvent => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  typing: false,
  ...over,
});
const ctrl = (key: string, over: Partial<ShortcutEvent> = {}) =>
  ev(key, { ctrlKey: true, ...over });
const meta = (key: string, over: Partial<ShortcutEvent> = {}) =>
  ev(key, { metaKey: true, ...over });

describe("shortcutFor", () => {
  it("undo / redo with Ctrl and Cmd, in either letter case", () => {
    expect(shortcutFor(ctrl("z"))).toBe("undo");
    expect(shortcutFor(meta("z"))).toBe("undo");
    expect(shortcutFor(ctrl("Z", { shiftKey: true }))).toBe("redo");
    expect(shortcutFor(meta("z", { shiftKey: true }))).toBe("redo");
    expect(shortcutFor(ctrl("y"))).toBe("redo");
    expect(shortcutFor(meta("Y"))).toBe("redo");
  });

  it("delete, duplicate, select all, escape, search, help", () => {
    expect(shortcutFor(ev("Delete"))).toBe("delete");
    expect(shortcutFor(ev("Backspace"))).toBe("delete");
    expect(shortcutFor(ctrl("d"))).toBe("duplicate");
    expect(shortcutFor(meta("D"))).toBe("duplicate");
    expect(shortcutFor(ctrl("a"))).toBe("select-all");
    expect(shortcutFor(ev("Escape"))).toBe("clear-selection");
    expect(shortcutFor(ctrl("f"))).toBe("focus-search");
    expect(shortcutFor(meta("f"))).toBe("focus-search");
    expect(shortcutFor(ev("?", { shiftKey: true }))).toBe("help");
  });

  it("copy, cut and paste need a modifier and are left to text fields", () => {
    expect(shortcutFor(ctrl("c"))).toBe("copy");
    expect(shortcutFor(meta("X"))).toBe("cut");
    expect(shortcutFor(ctrl("v"))).toBe("paste");
    expect(shortcutFor(ev("c"))).toBeNull();
    expect(shortcutFor(ctrl("c", { shiftKey: true }))).toBeNull();
    expect(shortcutFor(ctrl("v", { altKey: true }))).toBeNull();
    for (const k of ["c", "x", "v"]) expect(shortcutFor(ctrl(k, { typing: true }))).toBeNull();
  });

  it("L toggles the connection mode, but not while typing or with modifiers", () => {
    expect(shortcutFor(ev("l"))).toBe("toggle-connection-mode");
    expect(shortcutFor(ev("L", { shiftKey: true }))).toBe("toggle-connection-mode");
    expect(shortcutFor(ev("l", { typing: true }))).toBeNull();
    expect(shortcutFor(ev("l", { altKey: true }))).toBeNull();
    expect(shortcutFor(ctrl("l"))).toBeNull();
  });

  it("ignores everything but focus-search while typing", () => {
    for (const e of [
      ctrl("z"),
      ctrl("y"),
      ctrl("d"),
      ctrl("a"),
      ev("Delete"),
      ev("Backspace"),
      ev("Escape"),
      ev("?"),
    ]) {
      expect(shortcutFor({ ...e, typing: true })).toBeNull();
    }
    expect(shortcutFor(ctrl("f", { typing: true }))).toBe("focus-search");
  });

  it("ignores plain letters, unknown chords, Alt chords and modified '?'", () => {
    expect(shortcutFor(ev("z"))).toBeNull();
    expect(shortcutFor(ev("a"))).toBeNull();
    expect(shortcutFor(ev("d"))).toBeNull();
    expect(shortcutFor(ctrl("q"))).toBeNull();
    expect(shortcutFor(ctrl("z", { altKey: true }))).toBeNull();
    expect(shortcutFor(ev("Delete", { altKey: true }))).toBeNull();
    expect(shortcutFor(ctrl("d", { shiftKey: true }))).toBeNull();
    expect(shortcutFor(ctrl("y", { shiftKey: true }))).toBeNull();
    expect(shortcutFor(ev("Enter"))).toBeNull();
  });
});

describe("isTypingTarget", () => {
  const el = (tagName: string, extra: Record<string, unknown> = {}) =>
    ({
      tagName,
      isContentEditable: false,
      closest: () => null,
      ...extra,
    }) as unknown as EventTarget;
  it("recognises text-entry controls", () => {
    expect(isTypingTarget(el("INPUT", { type: "text" }))).toBe(true);
    expect(isTypingTarget(el("INPUT", { type: "search" }))).toBe(true);
    expect(isTypingTarget(el("TEXTAREA"))).toBe(true);
    expect(isTypingTarget(el("DIV", { isContentEditable: true }))).toBe(true);
    expect(isTypingTarget(el("DIV", { closest: () => ({}) }))).toBe(true); // inside a dialog
  });
  it("lets other targets through", () => {
    expect(isTypingTarget(el("INPUT", { type: "checkbox" }))).toBe(false);
    expect(isTypingTarget(el("BUTTON"))).toBe(false);
    expect(isTypingTarget(el("DIV"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("file shortcuts", () => {
  it("open, save and save as with Ctrl and Cmd", () => {
    expect(shortcutFor(ctrl("o"))).toBe("open");
    expect(shortcutFor(meta("O"))).toBe("open");
    expect(shortcutFor(ctrl("s"))).toBe("save");
    expect(shortcutFor(meta("S"))).toBe("save");
    expect(shortcutFor(ctrl("S", { shiftKey: true }))).toBe("save-as");
    expect(shortcutFor(meta("s", { shiftKey: true }))).toBe("save-as");
  });

  it("work while typing, but not with Alt or without a modifier", () => {
    expect(shortcutFor(ctrl("s", { typing: true }))).toBe("save");
    expect(shortcutFor(ctrl("s", { typing: true, shiftKey: true }))).toBe("save-as");
    expect(shortcutFor(ctrl("o", { typing: true }))).toBe("open");
    expect(shortcutFor(ctrl("s", { altKey: true }))).toBeNull();
    expect(shortcutFor(ev("s"))).toBeNull();
  });
});

describe("shortcutsBlocked", () => {
  it("blocks while a detach or logical dialog waits for an answer", () => {
    expect(shortcutsBlocked({ pendingDetach: null, pendingLogical: null })).toBe(false);
    expect(shortcutsBlocked({ pendingDetach: {}, pendingLogical: null })).toBe(true);
    expect(shortcutsBlocked({ pendingDetach: null, pendingLogical: { a: "x", b: "y" } })).toBe(
      true,
    );
  });
});
