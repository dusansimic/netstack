import { type NetstackDocument, validateSchema } from "@netstack/format";
import { del, get, set, update } from "idb-keyval";

/** One row of the "recent documents" list (also the metadata stored with a working copy). */
export interface RecentEntry {
  id: string;
  name: string;
  /** When the working copy was last written (ISO). Rows are sorted by it, newest first. */
  updatedAt: string;
  /** Name of the file the document was opened from / last saved to, when known. */
  fileName?: string;
  /** Changed since it was last opened from or saved to a file. */
  dirty: boolean;
}

export const RECENT_LIMIT = 50;
const RECENT_KEY = "recent";
const docKey = (id: string) => `doc:${id}`;
const handleKey = (id: string) => `handle:${id}`;

/** Example documents are pristine templates: never persisted. */
export const isExampleId = (id: string) => id.startsWith("example-");

export interface WorkingCopyMeta {
  fileName?: string | undefined;
  dirty: boolean;
}

export interface WorkingCopy {
  doc: NetstackDocument;
  meta: RecentEntry;
  handle?: FileSystemFileHandle;
}

/** Inserts/refreshes `entry` at the front of `list`, dropping duplicates and capping the length. */
export function upsertRecent(list: readonly RecentEntry[], entry: RecentEntry): RecentEntry[] {
  return [entry, ...list.filter((e) => e.id !== entry.id)].slice(0, RECENT_LIMIT);
}

export async function listRecent(): Promise<RecentEntry[]> {
  const list = await get<RecentEntry[]>(RECENT_KEY);
  return Array.isArray(list) ? list : [];
}

/** Writes the working copy and moves it to the top of the recent list. */
export async function saveWorkingCopy(
  doc: NetstackDocument,
  meta: WorkingCopyMeta,
  now: Date = new Date(),
): Promise<RecentEntry> {
  const entry: RecentEntry = {
    id: doc.document.id,
    name: doc.document.name,
    updatedAt: now.toISOString(),
    dirty: meta.dirty,
    ...(meta.fileName ? { fileName: meta.fileName } : {}),
  };
  await set(docKey(entry.id), doc);
  await update<RecentEntry[]>(RECENT_KEY, (list) =>
    upsertRecent(Array.isArray(list) ? list : [], entry),
  );
  return entry;
}

/** The stored document (re-validated: anything corrupt is treated as missing) and its metadata. */
export async function loadWorkingCopy(id: string): Promise<WorkingCopy | undefined> {
  if (isExampleId(id)) return undefined;
  const stored = await get<unknown>(docKey(id));
  if (!stored) return undefined;
  const result = validateSchema(stored);
  if (!result.ok) return undefined;
  const meta = (await listRecent()).find((e) => e.id === id) ?? {
    id,
    name: result.doc.document.name,
    updatedAt: result.doc.document.updatedAt,
    dirty: false,
  };
  const handle = await getHandle(id);
  return { doc: result.doc, meta, ...(handle ? { handle } : {}) };
}

export async function getHandle(id: string): Promise<FileSystemFileHandle | undefined> {
  try {
    return await get<FileSystemFileHandle>(handleKey(id));
  } catch {
    return undefined;
  }
}

/** Stores (or, with `undefined`, forgets) the file handle. Not every browser can clone handles. */
export async function setHandle(id: string, handle: FileSystemFileHandle | undefined) {
  try {
    if (handle) await set(handleKey(id), handle);
    else await del(handleKey(id));
  } catch {
    // Handles are an optimisation (save in place); losing one only means "Save" asks again.
  }
}

type RemovedListener = (id: string) => void;
const removedListeners = new Set<RemovedListener>();
/** Called after a working copy was deleted (so an open copy of it can be released). */
export function onWorkingCopyRemoved(listener: RemovedListener): () => void {
  removedListeners.add(listener);
  return () => removedListeners.delete(listener);
}

/** Forgets a document: its working copy, file handle and recent row. */
export async function removeRecent(id: string): Promise<void> {
  await del(docKey(id));
  await del(handleKey(id));
  await update<RecentEntry[]>(RECENT_KEY, (list) =>
    (Array.isArray(list) ? list : []).filter((e) => e.id !== id),
  );
  for (const listener of removedListeners) listener(id);
}
