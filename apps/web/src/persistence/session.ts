import { createDocument, type NetstackDocument } from "@netstack/format";
import type { EditorStore } from "@/store/editor-store";
import { contentChanged, type FileState, fileStore, resetFileState } from "./file-state";
import { isExampleId, onWorkingCopyRemoved, saveWorkingCopy } from "./working-copy";

export const AUTOSAVE_DELAY_MS = 1000;

export interface PersistenceSession {
  /** Writes a pending autosave right now. */
  flush(): Promise<void>;
  /**
   * Replaces the open document (history cleared) without marking it dirty. Flushes the previous
   * document's pending autosave first.
   */
  load(doc: NetstackDocument, state?: Partial<FileState>): Promise<void>;
  dispose(): void;
}

/** Should unloading the page warn? Unsaved-to-file work with nowhere else to live, or a pending write. */
export function shouldWarnOnUnload(s: Pick<FileState, "dirty" | "handle" | "autosave">): boolean {
  return (s.dirty && !s.handle) || s.autosave === "pending";
}

/**
 * Wires `store` to the working-copy storage: tracks the dirty flag, autosaves (debounced) and
 * flushes when the page is hidden. Examples are never written, and neither is a brand-new
 * document nobody touched.
 */
export function attachPersistence(
  store: EditorStore,
  { delayMs = AUTOSAVE_DELAY_MS }: { delayMs?: number } = {},
): PersistenceSession {
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Writes of the current document that were started and not finished. */
  let loading = 0;
  let inflight: Promise<void> = Promise.resolve();

  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const persistable = () =>
    !isExampleId(store.getState().doc.document.id) && fileStore.getState().touched;

  const write = (): Promise<void> => {
    timer = undefined;
    if (!persistable()) {
      if (fileStore.getState().autosave === "pending") fileStore.setState({ autosave: "idle" });
      return inflight;
    }
    const { doc } = store.getState();
    const { fileName, dirty } = fileStore.getState();
    inflight = saveWorkingCopy(doc, { fileName, dirty }).then(
      () => {
        if (store.getState().doc === doc && fileStore.getState().autosave === "pending") {
          fileStore.setState({ autosave: "saved" });
        }
      },
      (error) => {
        console.error("Autosave failed", error);
        fileStore.setState({ autosave: "error" });
      },
    );
    return inflight;
  };

  const schedule = (content: boolean) => {
    if (!persistable()) return;
    if (content) fileStore.setState({ autosave: "pending" });
    cancel();
    timer = setTimeout(() => void write(), delayMs);
  };

  const unsubscribe = store.subscribe((state, prev) => {
    if (state.doc === prev.doc || loading > 0) return;
    if (state.doc.document.id !== prev.doc.document.id) {
      // Someone replaced the document behind our back: start from a clean slate.
      cancel();
      resetFileState();
      return;
    }
    if (contentChanged(prev.doc, state.doc)) {
      fileStore.setState({ dirty: true, touched: true });
      schedule(true);
    } else {
      schedule(false);
    }
  });

  const flush = async () => {
    if (timer !== undefined) {
      cancel();
      await write();
    } else await inflight;
  };

  const flushQuietly = () => void flush();
  const onVisibility = () => {
    if (document.visibilityState === "hidden") flushQuietly();
  };
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!shouldWarnOnUnload(fileStore.getState())) return;
    e.preventDefault();
    e.returnValue = "";
  };
  const unsubscribeRemoved = onWorkingCopyRemoved((id) => {
    if (store.getState().doc.document.id !== id) return;
    cancel();
    loading++;
    try {
      store.getState().loadDocument(createDocument("Untitled"));
    } finally {
      loading--;
    }
    resetFileState();
  });
  const hasWindow = typeof window !== "undefined";
  if (hasWindow) {
    window.addEventListener("pagehide", flushQuietly);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("beforeunload", onBeforeUnload);
  }

  return {
    flush,
    async load(doc, state = {}) {
      await flush();
      cancel();
      loading++;
      try {
        store.getState().loadDocument(doc);
      } finally {
        loading--;
      }
      resetFileState(state);
    },
    dispose() {
      cancel();
      unsubscribe();
      unsubscribeRemoved();
      if (hasWindow) {
        window.removeEventListener("pagehide", flushQuietly);
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("beforeunload", onBeforeUnload);
      }
    },
  };
}
