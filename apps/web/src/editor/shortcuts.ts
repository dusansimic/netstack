export type ShortcutAction =
  | "undo"
  | "redo"
  | "delete"
  | "duplicate"
  | "copy"
  | "cut"
  | "paste"
  | "select-all"
  | "clear-selection"
  | "focus-search"
  | "help"
  | "toggle-connection-mode"
  | "open"
  | "save"
  | "save-as";

/** The parts of a KeyboardEvent the dispatcher needs; `typing` = focus is in a text-entry control. */
export interface ShortcutEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  typing: boolean;
}

/**
 * Maps a key event to an editor action. Pure. While typing, everything except "focus search" and the file shortcuts is
 * left to the focused control (native text undo, Backspace, select-all...).
 */
export function shortcutFor(e: ShortcutEvent): ShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey && key === "f" && !e.shiftKey) return "focus-search";
  // File shortcuts also work while typing (Ctrl+S in the name field must not save the web page).
  if (mod && !e.altKey) {
    if (key === "s") return e.shiftKey ? "save-as" : "save";
    if (key === "o" && !e.shiftKey) return "open";
  }
  if (e.typing) return null;
  if (mod && !e.altKey) {
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    if (key === "y" && !e.shiftKey) return "redo";
    if (key === "d" && !e.shiftKey) return "duplicate";
    if (key === "c" && !e.shiftKey) return "copy";
    if (key === "x" && !e.shiftKey) return "cut";
    if (key === "v" && !e.shiftKey) return "paste";
    if (key === "a" && !e.shiftKey) return "select-all";
    return null;
  }
  if (e.altKey) return null;
  if (key === "Delete" || key === "Backspace") return "delete";
  if (key === "Escape") return "clear-selection";
  if (key === "?") return "help";
  if (key === "l") return "toggle-connection-mode";
  return null;
}

/** Is the event target something that takes keyboard input of its own? */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (el as HTMLInputElement).type;
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(
      type,
    );
  }
  // Open dialogs / menus / listboxes handle their own keys.
  return !!el.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
}

export interface ShortcutDoc {
  keys: string;
  description: string;
}

/** For the help dialog. "Mod" renders as Ctrl or Cmd. */
export const SHORTCUT_DOCS: readonly ShortcutDoc[] = [
  { keys: "Mod+Z", description: "Undo" },
  { keys: "Mod+Shift+Z", description: "Redo" },
  { keys: "Mod+Y", description: "Redo" },
  { keys: "Delete / Backspace", description: "Delete selection (devices cascade to their cables)" },
  { keys: "Mod+D", description: "Duplicate the selection (cables between copied devices too)" },
  { keys: "Mod+C", description: "Copy the selection (also as text, to paste into another tab)" },
  { keys: "Mod+X", description: "Cut the selection" },
  { keys: "Mod+V", description: "Paste at the pointer (or next to the original)" },
  { keys: "Mod+A", description: "Select all" },
  { keys: "Esc", description: "Clear selection" },
  { keys: "Mod+O", description: "Open a file" },
  { keys: "Mod+S", description: "Save" },
  { keys: "Mod+Shift+S", description: "Save as" },
  { keys: "Mod+F", description: "Search devices, ports, networks, addresses, cables and groups" },
  { keys: "L", description: "Toggle connection mode (physical cables / logical links)" },
  { keys: "Shift+drag", description: "Box select" },
  { keys: "Mod+click", description: "Add to selection" },
  { keys: "?", description: "Show this help" },
];

/** While a dialog waits for an answer (drag out of a host, logical link) no editor shortcut runs. */
export const shortcutsBlocked = (ui: {
  pendingDetach: unknown;
  pendingLogical: unknown;
}): boolean => ui.pendingDetach !== null || ui.pendingLogical !== null;
