import {
  type NetstackDocument,
  newId,
  parseDocument,
  serializeDocument,
  validateSchema,
} from "@netstack/format";
import { fileOpen, fileSave } from "browser-fs-access";
import { toast } from "sonner";
import { editorStore } from "@/store";
import { askConfirm, showOpenFailure } from "./dialogs";
import { contentChanged, fileStore } from "./file-state";
import { fileNameFor, isAbortError, migrationMessage, openFailureFrom } from "./helpers";
import { persistence } from "./index";
import { isExampleId, loadWorkingCopy, saveWorkingCopy, setHandle } from "./working-copy";

const FILE_TYPES = {
  mimeTypes: ["application/json"],
  extensions: [".json"],
  description: "Netstack document",
};

/**
 * Opens a file picker and, when the file is a valid document, makes it the open document.
 * The picker is requested synchronously: WebKit only opens it inside the user's click handler.
 */
export async function openFile(navigate: (to: string) => void): Promise<void> {
  let file: File & { handle?: FileSystemFileHandle };
  try {
    file = await fileOpen(FILE_TYPES);
  } catch (e) {
    if (!isAbortError(e)) toast.error(`Could not open the file: ${(e as Error).message}`);
    return;
  }

  const result = parseDocument(await file.text());
  if (!result.ok || !result.doc) {
    showOpenFailure(openFailureFrom(file.name, result));
    return;
  }
  // An example's id would make the document behave like a pristine template.
  const doc: NetstackDocument = isExampleId(result.doc.document.id)
    ? { ...result.doc, document: { ...result.doc.document, id: newId() } }
    : result.doc;
  const id = doc.document.id;

  await persistence.flush();
  const existing = await loadWorkingCopy(id);
  if (existing?.meta.dirty && serializeDocument(existing.doc) !== serializeDocument(doc)) {
    const replace = await askConfirm({
      title: "Replace unsaved changes?",
      description: `"${existing.doc.document.name}" has changes that were never saved to a file. Opening ${file.name} replaces them.`,
      confirmLabel: "Replace",
    });
    if (!replace) return;
  }

  const message = migrationMessage(result.migrationsApplied);
  if (message) toast.info(message);

  await persistence.load(doc, {
    handle: file.handle,
    fileName: file.name,
    touched: true,
    autosave: "saved",
  });
  await saveWorkingCopy(doc, { fileName: file.name, dirty: false });
  await setHandle(id, file.handle);
  navigate(`/edit/${id}`);
}

/** Saves to the file the document came from (or asks where, for a new one / `saveAs`). */
export async function saveDocument({
  saveAs = false,
}: {
  saveAs?: boolean;
} = {}): Promise<boolean> {
  const snapshot = editorStore.getState().doc;
  const stamped: NetstackDocument = {
    ...snapshot,
    document: { ...snapshot.document, updatedAt: new Date().toISOString() },
  };
  const check = validateSchema(stamped);
  if (!check.ok) {
    console.error("Refusing to save an invalid document", check.errors);
    toast.error("Not saved: the document is invalid (this is a bug)", {
      description: check.errors
        .slice(0, 3)
        .map((e) => `${e.path || "/"} ${e.message}`)
        .join("\n"),
    });
    return false;
  }

  const state = fileStore.getState();
  let handle = saveAs ? undefined : state.handle;
  if (handle && !(await canWrite(handle))) handle = undefined;
  const suggested = (!saveAs && state.fileName) || fileNameFor(snapshot.document.name);
  const blob = new Blob([serializeDocument(stamped)], { type: "application/json" });

  let written: FileSystemFileHandle | null;
  try {
    written = await fileSave(blob, { fileName: suggested, ...FILE_TYPES }, handle ?? null);
  } catch (e) {
    if (!isAbortError(e)) toast.error(`Could not save: ${(e as Error).message}`);
    return false;
  }

  const fileName = written?.name ?? suggested;
  const current = editorStore.getState().doc;
  const unchanged = !contentChanged(snapshot, current);
  // Only stamp the in-memory document when it still is what was written.
  if (unchanged) editorStore.getState().stampSaved(stamped.document.updatedAt);
  const lastSavedAt = stamped.document.updatedAt;
  fileStore.setState({
    handle: written ?? undefined,
    fileName,
    dirty: !unchanged,
    lastSavedAt,
    touched: true,
    autosave: "saved",
  });
  const latest = editorStore.getState().doc;
  // Examples stay pristine templates: saving one to a file never creates a working copy.
  if (!isExampleId(latest.document.id)) {
    await setHandle(latest.document.id, written ?? undefined);
    await saveWorkingCopy(latest, { fileName, dirty: !unchanged });
  }
  toast.success(`Saved ${fileName}`);
  return true;
}

async function canWrite(handle: FileSystemFileHandle): Promise<boolean> {
  try {
    const opts = { mode: "readwrite" } as const;
    const h = handle as FileSystemFileHandle & {
      queryPermission?: (o: typeof opts) => Promise<PermissionState>;
      requestPermission?: (o: typeof opts) => Promise<PermissionState>;
    };
    if (!h.queryPermission) return true;
    if ((await h.queryPermission(opts)) === "granted") return true;
    return (await h.requestPermission?.(opts)) === "granted";
  } catch {
    return false;
  }
}
