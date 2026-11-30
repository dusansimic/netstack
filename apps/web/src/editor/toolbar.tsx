import { useReactFlow } from "@xyflow/react";
import { Keyboard, Maximize, Redo2, Undo2 } from "lucide-react";
import { forwardRef, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { editorStore, useEditorStore, useHistory } from "@/store";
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

export const Toolbar = forwardRef<HTMLInputElement, { onHelp: () => void }>(function Toolbar(
  { onHelp },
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
