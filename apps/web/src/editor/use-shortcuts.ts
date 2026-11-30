import { useEffect } from "react";
import { editorStore } from "@/store";
import { isTypingTarget, type ShortcutAction, shortcutFor } from "./shortcuts";

export interface ShortcutHandlers {
  focusSearch: () => void;
  showHelp: () => void;
}

/** Runs the editor action for `action` against the store. */
export function runShortcut(action: ShortcutAction, handlers: ShortcutHandlers) {
  const s = editorStore.getState();
  switch (action) {
    case "undo":
      return s.undo();
    case "redo":
      return s.redo();
    case "delete":
      return s.deleteSelection();
    case "duplicate":
      return void s.duplicateDevices(s.ui.selection.deviceIds);
    case "select-all":
      return s.selectAll();
    case "clear-selection":
      return s.clearSelection();
    case "focus-search":
      return handlers.focusSearch();
    case "help":
      return handlers.showHelp();
  }
}

/** Window-level keyboard shortcuts for the editor. */
export function useShortcuts(handlers: ShortcutHandlers) {
  const { focusSearch, showHelp } = handlers;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const action = shortcutFor({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        typing: isTypingTarget(e.target),
      });
      if (!action) return;
      e.preventDefault();
      runShortcut(action, { focusSearch, showHelp });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusSearch, showHelp]);
}
