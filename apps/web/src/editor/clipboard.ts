import { editorStore } from "@/store";
import { type Fragment, PASTE_OFFSET, parseFragment, serializeFragment } from "@/store/fragment";

/**
 * Editor clipboard: a fragment is written to the system clipboard as JSON text (so it can travel
 * to another tab or window) and kept in memory (works where the async clipboard API is denied:
 * Firefox, WebKit, insecure contexts). Reading prefers the system clipboard.
 */

interface Memory {
  fragment: Fragment;
  /** Serialized fragment; identifies a copy so repeated pastes of it can be told apart. */
  text: string;
  cut: boolean;
}

let memory: Memory | null = null;
/** Pastes of the current copy so far, and where the last pointer paste went. */
let pastes = 0;
let lastAt: { x: number; y: number } | null = null;
let pointerRun = 0;
/** Did the last write to the system clipboard succeed (a failed one must not hide the memory)? */
let systemWriteOk = false;
let pendingWrite: Promise<void> = Promise.resolve();

/** Test hook: forget everything. */
export function resetClipboard(): void {
  memory = null;
  pastes = 0;
  pointerRun = 0;
  lastAt = null;
  systemWriteOk = false;
  pendingWrite = Promise.resolve();
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([p, new Promise<undefined>((resolve) => setTimeout(resolve, ms))]);

/** Remembers `fragment` and mirrors it to the system clipboard (best effort). */
export function storeFragment(fragment: Fragment, opts: { cut?: boolean } = {}): string {
  const text = serializeFragment(fragment);
  memory = { fragment, text, cut: !!opts.cut };
  pastes = 0;
  pointerRun = 0;
  lastAt = null;
  return text;
}

function writeSystem(text: string): void {
  systemWriteOk = false;
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  if (!clipboard?.writeText) return;
  pendingWrite = withTimeout(
    clipboard.writeText(text).then(() => {
      systemWriteOk = true;
    }),
    1000,
  )
    .then(() => undefined)
    .catch(() => undefined);
}

/** Copy (or cut) the current selection. Returns false when nothing copyable is selected. */
export function copySelection(opts: { cut?: boolean } = {}): boolean {
  const s = editorStore.getState();
  const fragment = opts.cut ? s.cutSelection() : s.copySelection();
  if (!fragment) return false;
  writeSystem(storeFragment(fragment, opts));
  return true;
}

/**
 * What a paste should insert, given the system clipboard text (`undefined`: it could not be read):
 * a fragment found there, else the in-memory copy when the system clipboard was unreadable or our
 * write to it failed, else nothing (the clipboard holds something unrelated).
 */
export function resolvePaste(text: string | undefined): { fragment: Fragment; key: string } | null {
  if (text) {
    if (memory && text === memory.text) return { fragment: memory.fragment, key: memory.text };
    const fragment = parseFragment(text);
    if (fragment) return { fragment, key: text };
    if (systemWriteOk) return null;
  }
  return memory ? { fragment: memory.fragment, key: memory.text } : null;
}

async function readSystemText(): Promise<string | undefined> {
  try {
    await pendingWrite;
    if (typeof navigator === "undefined" || !navigator.clipboard?.readText) return undefined;
    // Firefox asks the user to confirm a paste popup; do not wait for it forever.
    return await withTimeout(navigator.clipboard.readText(), 400);
  } catch {
    return undefined;
  }
}

/** Pastes `resolved` (see `resolvePaste`); `at` is the flow position under the pointer, if any. */
export function pasteResolved(
  resolved: { fragment: Fragment; key: string },
  at?: { x: number; y: number },
): boolean {
  const same = memory?.text === resolved.key;
  if (!same) {
    // Fragment from outside (another tab): treated as a fresh copy.
    pastes = 0;
    pointerRun = 0;
    lastAt = null;
  }
  let target: { x: number; y: number } | undefined;
  let offset = PASTE_OFFSET;
  if (at) {
    // Pasting again without moving the pointer steps down-right so copies do not stack.
    pointerRun = lastAt && Math.hypot(at.x - lastAt.x, at.y - lastAt.y) < 4 ? pointerRun + 1 : 0;
    target = { x: at.x + pointerRun * PASTE_OFFSET, y: at.y + pointerRun * PASTE_OFFSET };
  } else {
    // A cut fragment first returns to where it came from; every further paste moves on.
    const base = same && memory?.cut ? 0 : 1;
    offset = (pastes + base) * PASTE_OFFSET;
  }
  const result = editorStore.getState().paste(resolved.fragment, target, offset);
  if (!result) return false;
  pastes += 1;
  lastAt = at ?? null;
  return true;
}

/** Ctrl+V: reads the system clipboard (falls back to the in-memory copy) and pastes. */
export async function pasteFromClipboard(at?: { x: number; y: number }): Promise<boolean> {
  const resolved = resolvePaste(await readSystemText());
  return resolved ? pasteResolved(resolved, at) : false;
}
