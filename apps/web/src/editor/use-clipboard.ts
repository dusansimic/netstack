import { useReactFlow } from "@xyflow/react";
import { type RefObject, useCallback, useEffect, useRef } from "react";
import { editorStore } from "@/store";
import {
  copySelection,
  pasteFromClipboard,
  pasteResolved,
  resolvePaste,
  storeFragment,
} from "./clipboard";
import { isTypingTarget, shortcutsBlocked } from "./shortcuts";

export interface ClipboardHandlers {
  copy: () => void;
  cut: () => void;
  paste: () => void;
}

/** Is the user selecting text on the page (the browser should copy that, not the canvas)? */
export const hasTextSelection = (): boolean => (window.getSelection()?.toString() ?? "") !== "";

/**
 * Clipboard handlers for the keyboard shortcuts plus the native copy / cut / paste events (browser
 * menu, touch bars) that fire when no text field has focus. Pastes land under the pointer while it
 * is over the canvas (`canvasRef`), else next to the original.
 */
export function useClipboard(canvasRef: RefObject<HTMLElement | null>): ClipboardHandlers {
  const { screenToFlowPosition } = useReactFlow();
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const flowPoint = useRef(screenToFlowPosition);
  flowPoint.current = screenToFlowPosition;

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
    };
    const leave = () => {
      pointer.current = null;
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerdown", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [canvasRef]);

  const target = useCallback(() => {
    const p = pointer.current;
    return p ? flowPoint.current({ x: p.x, y: p.y }) : undefined;
  }, []);

  const copy = useCallback(() => void copySelection(), []);
  const cut = useCallback(() => void copySelection({ cut: true }), []);
  const paste = useCallback(() => void pasteFromClipboard(target()), [target]);

  useEffect(() => {
    const skip = (e: ClipboardEvent) =>
      e.defaultPrevented || shortcutsBlocked(editorStore.getState().ui) || isTypingTarget(e.target);
    const onCopy = (e: ClipboardEvent, cut: boolean) => {
      if (skip(e) || hasTextSelection() || !e.clipboardData) return;
      const fragment = cut
        ? editorStore.getState().cutSelection()
        : editorStore.getState().copySelection();
      if (!fragment) return;
      e.clipboardData.setData("text/plain", storeFragment(fragment, { cut }));
      e.preventDefault();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (skip(e) || !e.clipboardData) return;
      if (editorStore.getState().ui.mainView === "tables") return;
      const resolved = resolvePaste(e.clipboardData.getData("text/plain") || undefined);
      if (!resolved) return;
      e.preventDefault();
      pasteResolved(resolved, target());
    };
    const copyListener = (e: ClipboardEvent) => onCopy(e, false);
    const cutListener = (e: ClipboardEvent) => onCopy(e, true);
    document.addEventListener("copy", copyListener);
    document.addEventListener("cut", cutListener);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", copyListener);
      document.removeEventListener("cut", cutListener);
      document.removeEventListener("paste", onPaste);
    };
  }, [target]);

  return { copy, cut, paste };
}
