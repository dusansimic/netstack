import { useEffect } from "react";
import { editorStore } from "@/store";
import { isTypingTarget, type ShortcutAction, shortcutFor, shortcutsBlocked } from "./shortcuts";
import { type ClipboardHandlers, hasTextSelection } from "./use-clipboard";

export interface ShortcutHandlers extends ClipboardHandlers {
  focusSearch: () => void;
  showHelp: () => void;
  openFile: () => void;
  save: () => void;
  saveAs: () => void;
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
      return s.duplicateSelection();
    case "copy":
      return handlers.copy();
    case "cut":
      return handlers.cut();
    case "paste":
      return handlers.paste();
    case "select-all":
      return s.selectAll();
    case "clear-selection":
      return s.clearSelection();
    case "focus-search":
      return handlers.focusSearch();
    case "help":
      return handlers.showHelp();
    case "toggle-connection-mode":
      return s.setConnectionMode(s.ui.connectionMode === "logical" ? "physical" : "logical");
    case "open":
      return handlers.openFile();
    case "save":
      return handlers.save();
    case "save-as":
      return handlers.saveAs();
  }
}

/** Window-level keyboard shortcuts for the editor. */
export function useShortcuts(handlers: ShortcutHandlers) {
  const { focusSearch, showHelp, openFile, save, saveAs, copy, cut, paste } = handlers;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (shortcutsBlocked(editorStore.getState().ui)) return;
      const action = shortcutFor({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        typing: isTypingTarget(e.target),
      });
      if (!action) return;
      if (action === "copy" || action === "cut" || action === "paste") {
        // Selected text (tables, problems, inspector labels) copies natively; tables view never
        // pastes into the hidden canvas.
        if (action !== "paste" && hasTextSelection()) return;
        if (editorStore.getState().ui.mainView === "tables" && action === "paste") return;
      }
      e.preventDefault();
      runShortcut(action, { focusSearch, showHelp, openFile, save, saveAs, copy, cut, paste });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusSearch, showHelp, openFile, save, saveAs, copy, cut, paste]);
}
