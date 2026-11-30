import { useReactFlow } from "@xyflow/react";
import { FolderOpen, Keyboard, Maximize, Redo2, Save, Undo2 } from "lucide-react";
import { forwardRef, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFileState } from "@/persistence/file-state";
import { editorStore, useEditorStore, useHistory } from "@/store";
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
  return (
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
      <span className="ml-auto text-xs text-muted-foreground">Physical connections</span>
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
  );
});
