import { instantiateTemplate } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Canvas } from "@/canvas/canvas";
import { faceplateFor } from "@/canvas/faceplate";
import { findFreePosition } from "@/canvas/placement";
import { openFile, saveDocument } from "@/persistence/file-actions";
import { useFileState } from "@/persistence/file-state";
import { editorStore, useEditorStore } from "@/store";
import { Inspector } from "./inspector/inspector";
import { Palette } from "./palette";
import { ProblemsPanel } from "./problems-panel";
import { focusSearch } from "./search-box";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { Toolbar } from "./toolbar";
import { useShortcuts } from "./use-shortcuts";

/** `• name — Netstack` while there are unsaved changes. */
function useDocumentTitle() {
  const name = useEditorStore((s) => s.doc.document.name);
  const dirty = useFileState((s) => s.dirty);
  useEffect(() => {
    const previous = document.title;
    document.title = `${dirty ? "• " : ""}${name} — Netstack`;
    return () => {
      document.title = previous;
    };
  }, [name, dirty]);
}

function EditorLayout() {
  const docId = useEditorStore((s) => s.doc.document.id);
  const { screenToFlowPosition } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const showHelp = useCallback(() => setHelpOpen(true), []);
  const focusSearchBox = useCallback(() => focusSearch(searchRef.current), []);
  const navigate = useNavigate();
  useDocumentTitle();
  const onOpen = useCallback(() => void openFile(navigate), [navigate]);
  const onSave = useCallback(() => {
    // Commit a half-typed document name first.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    void saveDocument();
  }, []);
  const onSaveAs = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    void saveDocument({ saveAs: true });
  }, []);
  useShortcuts({
    focusSearch: focusSearchBox,
    showHelp,
    openFile: onOpen,
    save: onSave,
    saveAs: onSaveAs,
  });

  /** Adds `template` at the middle of the visible canvas, on a free spot. */
  const addAtViewportCenter = useCallback(
    (template: DeviceType) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      const center = screenToFlowPosition({
        x: rect ? rect.left + rect.width / 2 : window.innerWidth / 2,
        y: rect ? rect.top + rect.height / 2 : window.innerHeight / 2,
      });
      const state = editorStore.getState();
      const size = faceplateFor(instantiateTemplate(template), "faceplate", new Set());
      const occupied = state.flow.nodes
        .filter((n) => !n.parentId && n.type === "device")
        .map((n) => ({
          x: n.position.x,
          y: n.position.y,
          w: n.measured?.width ?? n.width ?? 160,
          h: n.measured?.height ?? n.height ?? 80,
        }));
      const position = findFreePosition(occupied, center, { w: size.width, h: size.height });
      const id = state.addDevice(template, position);
      state.select({ deviceIds: [id], linkIds: [] });
    },
    [screenToFlowPosition],
  );

  return (
    <div className="-m-6 flex h-[calc(100svh-3rem)] flex-col overflow-hidden" data-testid="editor">
      <h1 className="sr-only">Editor</h1>
      <span className="sr-only" data-testid="doc-id">
        {docId}
      </span>
      <Toolbar
        ref={searchRef}
        onHelp={showHelp}
        onOpen={onOpen}
        onSave={onSave}
        onSaveAs={onSaveAs}
      />
      <div className="flex min-h-0 flex-1">
        <Palette onAdd={addAtViewportCenter} />
        <div ref={canvasRef} className="relative min-w-0 flex-1">
          <Canvas />
        </div>
        <aside
          aria-label="Inspector"
          data-testid="inspector-panel"
          className="hidden w-80 shrink-0 border-l lg:block"
        >
          <Inspector />
        </aside>
      </div>
      <ProblemsPanel />
      <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  );
}

export function EditorPage() {
  return (
    <ReactFlowProvider>
      <EditorLayout />
    </ReactFlowProvider>
  );
}
