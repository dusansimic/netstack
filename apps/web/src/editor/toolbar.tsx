import { useReactFlow } from "@xyflow/react";
import { FolderOpen, Keyboard, Loader2, Maximize, Network, Redo2, Save, Undo2 } from "lucide-react";
import { forwardRef, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { arrangeDocument } from "@/layout/arrange";
import { rootNodeRefs } from "@/layout/elk-graph";
import { useFileState } from "@/persistence/file-state";
import {
  type ConnectionMode,
  editorStore,
  LAYERS,
  layerVisible,
  type MainView,
  useEditorStore,
  useHistory,
} from "@/store";
import { ExportMenu } from "./export-menu";
import { ProblemStatusButton } from "./problems-panel";
import { SearchBox } from "./search-box";

function DocumentName() {
  const name = useEditorStore((s) => s.doc.document.name);
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  const commit = () => {
    const next = draft.trim();
    if (next && next !== name) editorStore.getState().setDocumentName(next);
    else setDraft(name);
  };
  return (
    <Input
      aria-label="Document name"
      data-testid="doc-name"
      className="h-8 w-56 font-medium"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(name);
      }}
    />
  );
}

const AUTOSAVE_LABEL = {
  idle: "",
  pending: "Saving…",
  saved: "Autosaved",
  error: "Autosave failed",
} as const;

/** Unsaved marker, file name and autosave status next to the document name. */
function FileStatus() {
  const dirty = useFileState((s) => s.dirty);
  const fileName = useFileState((s) => s.fileName);
  const autosave = useFileState((s) => s.autosave);
  return (
    <>
      {dirty && (
        <Badge variant="outline" data-testid="dirty-indicator" title="Changed since last file save">
          Unsaved
        </Badge>
      )}
      {fileName && (
        <span className="max-w-40 truncate text-xs text-muted-foreground" data-testid="file-name">
          {fileName}
        </span>
      )}
      {autosave !== "idle" && (
        <span
          className={`text-xs ${autosave === "error" ? "text-destructive" : "text-muted-foreground"}`}
          data-testid="autosave-status"
        >
          {AUTOSAVE_LABEL[autosave]}
        </span>
      )}
    </>
  );
}

/** "Connect: Physical | Logical": what dragging between handles creates (shortcut L). */
function ConnectionModeToggle() {
  const mode = useEditorStore((s) => s.ui.connectionMode);
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs text-muted-foreground">Connect:</span>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={0}
        aria-label="Connection mode"
        value={mode}
        onValueChange={(v) => {
          if (v) editorStore.getState().setConnectionMode(v as ConnectionMode);
        }}
      >
        <ToggleGroupItem
          value="physical"
          data-testid="connection-mode-physical"
          title="Draw cables between ports (L toggles)"
        >
          Physical
        </ToggleGroupItem>
        <ToggleGroupItem
          value="logical"
          data-testid="connection-mode-logical"
          title="Draw logical links between devices (L toggles)"
        >
          Logical
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}

/** Per-layer visibility, stored in the document's view. */
function LayerToggles() {
  const view = useEditorStore((s) => s.doc.views[0]);
  return (
    <div className="flex items-center gap-1">
      <span className="text-xs text-muted-foreground">Layers:</span>
      {LAYERS.map((layer) => {
        const visible = layerVisible(view, layer);
        return (
          <Toggle
            key={layer}
            size="sm"
            className="data-[state=off]:text-muted-foreground data-[state=off]:line-through"
            pressed={visible}
            data-testid={`layer-${layer}`}
            title={`${visible ? "Hide" : "Show"} ${layer} layer`}
            onPressedChange={(on) => editorStore.getState().setLayer(layer, on)}
          >
            {layer}
          </Toggle>
        );
      })}
    </div>
  );
}

/** Auto-layout of the root-level nodes with ELK (lazy loaded, runs in a worker). */
function ArrangeButton() {
  const rootCount = useEditorStore((s) => rootNodeRefs(s.doc).length);
  const [running, setRunning] = useState(false);
  const run = async () => {
    setRunning(true);
    try {
      await arrangeDocument();
    } catch (error) {
      toast.error(`Arrange failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setRunning(false);
    }
  };
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="toolbar-arrange"
      title="Arrange devices automatically (layered layout)"
      disabled={rootCount < 2 || running}
      onClick={run}
    >
      {running ? <Loader2 className="animate-spin" aria-hidden /> : <Network aria-hidden />} Arrange
    </Button>
  );
}

/** "Canvas | Tables": what fills the main area. */
function ViewToggle() {
  const view = useEditorStore((s) => s.ui.mainView);
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={0}
      aria-label="Main view"
      value={view}
      onValueChange={(v) => {
        if (v) editorStore.getState().setMainView(v as MainView);
      }}
    >
      <ToggleGroupItem value="canvas" data-testid="view-canvas" title="Diagram canvas">
        Canvas
      </ToggleGroupItem>
      <ToggleGroupItem
        value="tables"
        data-testid="view-tables"
        title="Devices, cables and ports as tables"
      >
        Tables
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

export interface ToolbarProps {
  onHelp: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
}

export const Toolbar = forwardRef<HTMLInputElement, ToolbarProps>(function Toolbar(
  { onHelp, onOpen, onSave, onSaveAs },
  searchRef,
) {
  const { canUndo, canRedo } = useHistory();
  const { fitView } = useReactFlow();
  const tablesShown = useEditorStore((s) => s.ui.mainView === "tables");
  return (
    <>
      <div
        role="toolbar"
        aria-label="Editor"
        className="flex h-11 shrink-0 items-center gap-2 border-b px-3"
      >
        <DocumentName />
        <FileStatus />
        <div className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Button
          variant="ghost"
          size="sm"
          data-testid="toolbar-open"
          title="Open file (Ctrl/Cmd+O)"
          onClick={onOpen}
        >
          <FolderOpen aria-hidden /> Open
        </Button>
        <Button
          variant="ghost"
          size="sm"
          data-testid="toolbar-save"
          title="Save (Ctrl/Cmd+S)"
          onClick={onSave}
        >
          <Save aria-hidden /> Save
        </Button>
        <Button
          variant="ghost"
          size="sm"
          data-testid="toolbar-save-as"
          title="Save as (Ctrl/Cmd+Shift+S)"
          onClick={onSaveAs}
        >
          Save as
        </Button>
        <ExportMenu />
        <div className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Button
          variant="ghost"
          size="sm"
          data-testid="toolbar-undo"
          disabled={!canUndo}
          onClick={() => editorStore.getState().undo()}
        >
          <Undo2 aria-hidden /> Undo
        </Button>
        <Button
          variant="ghost"
          size="sm"
          data-testid="toolbar-redo"
          disabled={!canRedo}
          onClick={() => editorStore.getState().redo()}
        >
          <Redo2 aria-hidden /> Redo
        </Button>
        <div className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Button
          variant="ghost"
          size="sm"
          data-testid="toolbar-fit"
          onClick={() => fitView({ padding: 0.1, duration: 0 })}
        >
          <Maximize aria-hidden /> Fit view
        </Button>
        <ArrangeButton />
        <div className="mx-1 h-5 w-px bg-border" aria-hidden />
        <ViewToggle />
        <span className="ml-auto" />
        <SearchBox ref={searchRef} />
        <ProblemStatusButton />
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid="toolbar-help"
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
          onClick={onHelp}
        >
          <Keyboard aria-hidden />
        </Button>
      </div>
      {!tablesShown && (
        <div
          role="toolbar"
          aria-label="Canvas"
          className="flex h-9 shrink-0 items-center gap-4 border-b px-3"
        >
          <ConnectionModeToggle />
          <div className="h-5 w-px bg-border" aria-hidden />
          <LayerToggles />
        </div>
      )}
    </>
  );
});
