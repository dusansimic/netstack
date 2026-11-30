import type { NetstackDocument } from "@netstack/format";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

export type AutosaveStatus = "idle" | "pending" | "saved" | "error";

/** Where the open document lives on disk (not history tracked). */
export interface FileState {
  handle?: FileSystemFileHandle | undefined;
  fileName?: string | undefined;
  /** Content changed since the document was loaded, opened or last saved to a file. */
  dirty: boolean;
  lastSavedAt?: string | undefined;
  autosave: AutosaveStatus;
  /** Worth persisting: it was edited at least once or came from a file / working copy. */
  touched: boolean;
}

export const INITIAL_FILE_STATE: FileState = { dirty: false, autosave: "idle", touched: false };

export const fileStore = createStore<FileState>()(() => INITIAL_FILE_STATE);
export const resetFileState = (patch: Partial<FileState> = {}) =>
  fileStore.setState({ ...INITIAL_FILE_STATE, ...patch }, true);

export function useFileState<T>(selector: (s: FileState) => T): T {
  return useStore(fileStore, selector);
}

const same = (a: unknown, b: unknown) => a === b;

/**
 * Did the content of the document change (not just the viewport or the bookkeeping timestamp)?
 * Relies on structural sharing: unchanged parts keep their object identity across edits.
 */
export function contentChanged(a: NetstackDocument, b: NetstackDocument): boolean {
  if (a === b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const va = (a as unknown as Record<string, unknown>)[key];
    const vb = (b as unknown as Record<string, unknown>)[key];
    if (same(va, vb)) continue;
    if (key === "document" && !objectsDiffer(va, vb, ["updatedAt"])) continue;
    if (key === "views" && !viewsDiffer(a.views, b.views)) continue;
    return true;
  }
  return false;
}

function objectsDiffer(a: unknown, b: unknown, ignore: readonly string[]): boolean {
  const oa = a as Record<string, unknown>;
  const ob = b as Record<string, unknown>;
  for (const key of new Set([...Object.keys(oa), ...Object.keys(ob)])) {
    if (ignore.includes(key)) continue;
    if (!same(oa[key], ob[key])) return true;
  }
  return false;
}

function viewsDiffer(a: NetstackDocument["views"], b: NetstackDocument["views"]): boolean {
  if (a.length !== b.length) return true;
  return a.some((va, i) => va !== b[i] && objectsDiffer(va, b[i], ["viewport"]));
}
