import type { NetstackDocument } from "@netstack/format";
import { fileStore } from "@/persistence/file-state";
import { editorStore } from "./index";

export interface NetstackTestHook {
  getDocument(): NetstackDocument;
  getState(): {
    documentId: string;
    selection: {
      deviceIds: string[];
      linkIds: string[];
      logicalLinkIds: string[];
      groupIds: string[];
    };
    nodeCount: number;
    edgeCount: number;
    canUndo: boolean;
    canRedo: boolean;
    connectionMode: string;
    problemCodes: string[];
    /** Codes of the problems with severity "error". */
    errorCodes: string[];
    newLinkId: string | null;
    dirty: boolean;
    fileName: string | undefined;
    autosave: "idle" | "pending" | "saved" | "error";
  };
}

declare global {
  interface Window {
    __netstack?: NetstackTestHook;
  }
}

/** Read-only view of the editor for e2e tests (no secrets, always on). */
export function installTestHook(): void {
  window.__netstack = {
    getDocument: () => editorStore.getState().doc,
    getState: () => {
      const s = editorStore.getState();
      const file = fileStore.getState();
      return {
        documentId: s.doc.document.id,
        selection: s.ui.selection,
        nodeCount: s.flow.nodes.length,
        edgeCount: s.flow.edges.length,
        canUndo: s.canUndo(),
        canRedo: s.canRedo(),
        connectionMode: s.ui.connectionMode,
        problemCodes: s.ui.problems.map((p) => p.code),
        errorCodes: s.ui.problems.filter((p) => p.severity === "error").map((p) => p.code),
        newLinkId: s.ui.newLinkId,
        dirty: file.dirty,
        fileName: file.fileName,
        autosave: file.autosave,
      };
    },
  };
}
