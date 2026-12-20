import type { DeviceType } from "@netstack/format";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Canvas } from "@/canvas/canvas";
import { loadBrandedWhenIdle } from "@/catalog/branded-store";
import { openFile, saveDocument } from "@/persistence/file-actions";
import { useFileState } from "@/persistence/file-state";
import { useEditorStore } from "@/store";
import { TablesView } from "@/tables/tables-view";
import { DetachDialog } from "./detach-dialog";
import { Inspector } from "./inspector/inspector";
import { LogicalLinkDialog } from "./logical-link-dialog";
import { NetworksDialog } from "./networks/networks-dialog";
import { Palette, type PaletteGroupKind } from "./palette";
import { requestOrPlace } from "./place";
import { PlaceDeviceDialog } from "./place-device-dialog";
import { placeGroupFromStore } from "./place-group";
import { ProblemsPanel } from "./problems-panel";
import { focusSearch } from "./search-box";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { Toolbar } from "./toolbar";
import { useClipboard } from "./use-clipboard";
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
  const tablesShown = useEditorStore((s) => s.ui.mainView === "tables");
  const { screenToFlowPosition } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const showHelp = useCallback(() => setHelpOpen(true), []);
  const focusSearchBox = useCallback(() => focusSearch(searchRef.current), []);
  const navigate = useNavigate();
  useDocumentTitle();
  useEffect(() => loadBrandedWhenIdle(), []);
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
  const clipboard = useClipboard(canvasRef);
  useShortcuts({
    ...clipboard,
    focusSearch: focusSearchBox,
    showHelp,
    openFile: onOpen,
    save: onSave,
    saveAs: onSaveAs,
  });

  /** Middle of the visible canvas in flow coordinates, resolved when called (also at dialog confirm). */
  const viewportCenter = useCallback(() => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return screenToFlowPosition({
      x: rect ? rect.left + rect.width / 2 : window.innerWidth / 2,
      y: rect ? rect.top + rect.height / 2 : window.innerHeight / 2,
    });
  }, [screenToFlowPosition]);

  /** Adds `template` at the middle of the visible canvas, after asking for port counts if needed. */
  const addAtViewportCenter = useCallback(
    (template: DeviceType) => requestOrPlace(template, { kind: "center" }, viewportCenter),
    [viewportCenter],
  );

  const addGroupAtViewportCenter = useCallback(
    (kind: PaletteGroupKind) => placeGroupFromStore(kind, { kind: "center" }, viewportCenter),
    [viewportCenter],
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
        {!tablesShown && (
          <Palette onAdd={addAtViewportCenter} onAddGroup={addGroupAtViewportCenter} />
        )}
        <div ref={canvasRef} className="relative min-w-0 flex-1">
          {/* Stays mounted while the tables show: viewport, export and focus requests keep working. */}
          <div className={tablesShown ? "invisible h-full" : "h-full"} inert={tablesShown}>
            <Canvas />
          </div>
          {tablesShown && (
            <div className="absolute inset-0">
              <TablesView />
            </div>
          )}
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
      <PlaceDeviceDialog viewportCenter={viewportCenter} />
      <LogicalLinkDialog />
      <NetworksDialog />
      <DetachDialog />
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
