import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { createEditorStore, type EditorState } from "./editor-store";
import { attachProblemsRunner } from "./problems";

export * from "./doc-ops";
export * from "./editor-store";
export * from "./fragment";
export * from "./mapping";
export * from "./network-ops";
export * from "./problems";
export * from "./search";

/** The app-wide editor store (one open document at a time). */
export const editorStore = createEditorStore();
attachProblemsRunner(editorStore);

export function useEditorStore<T>(selector: (state: EditorState) => T): T {
  return useStore(editorStore, selector);
}

/** Reactive undo/redo availability. */
export function useHistory(): { canUndo: boolean; canRedo: boolean } {
  return useStore(
    editorStore.temporal,
    useShallow((t) => ({ canUndo: t.pastStates.length > 0, canRedo: t.futureStates.length > 0 })),
  );
}
