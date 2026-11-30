import { createDocument, type NetstackDocument, parseDocument } from "@netstack/format";
import { editorStore } from "@/store";

/** Example documents are code-split: each one is its own lazy chunk (campus is ~1 MB). */
export const EXAMPLE_LOADERS: Record<string, () => Promise<string>> = {
  "example-home": () =>
    import("@netstack/format/examples/home.netstack.json?raw").then((m) => m.default),
  "example-homelab": () =>
    import("@netstack/format/examples/homelab.netstack.json?raw").then((m) => m.default),
  "example-campus": () =>
    import("@netstack/format/examples/campus.netstack.json?raw").then((m) => m.default),
};

async function createFor(docId: string): Promise<NetstackDocument> {
  const loadExample = EXAMPLE_LOADERS[docId];
  if (loadExample) {
    const result = parseDocument(await loadExample());
    if (result.doc) {
      // Examples open fitted to the screen rather than at the author's stored viewport.
      const [view, ...rest] = result.doc.views;
      const { viewport: _viewport, ...fitted } = view;
      return { ...result.doc, views: [fitted, ...rest] };
    }
  }
  const doc = createDocument("Untitled");
  doc.document.id = docId;
  return doc;
}

/**
 * Makes `docId` the open document. An in-memory document with that id is kept as is; examples are
 * loaded from their bundled JSON; any other id starts a new empty document. (Persistence is a
 * later milestone.)
 */
export async function ensureDocument(docId: string): Promise<void> {
  if (editorStore.getState().doc.document.id === docId) return;
  editorStore.getState().loadDocument(await createFor(docId));
}
