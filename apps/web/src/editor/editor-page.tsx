import { instantiateTemplate } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { useCallback, useRef } from "react";
import { Canvas } from "@/canvas/canvas";
import { faceplateFor } from "@/canvas/faceplate";
import { findFreePosition } from "@/canvas/placement";
import { editorStore, useEditorStore } from "@/store";
import { Palette } from "./palette";
import { Toolbar } from "./toolbar";

function EditorLayout() {
  const docId = useEditorStore((s) => s.doc.document.id);
  const { screenToFlowPosition } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);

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
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <Palette onAdd={addAtViewportCenter} />
        <div ref={canvasRef} className="relative min-w-0 flex-1">
          <Canvas />
        </div>
        <aside
          aria-label="Inspector"
          data-testid="inspector-panel"
          className="hidden w-72 shrink-0 border-l p-3 text-sm text-muted-foreground lg:block"
        >
          Inspector
        </aside>
      </div>
      <section
        aria-label="Problems"
        data-testid="problems-panel"
        className="h-24 shrink-0 border-t p-3 text-sm text-muted-foreground"
      >
        Problems
      </section>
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
