import { editorStore } from "@/store";
import { computeArrange, type ElkSizes } from "./elk-graph";

/** Measured sizes of the flow nodes by id (React Flow `measured`, else explicit / initial size). */
export function measuredSizes(
  nodes: readonly {
    id: string;
    measured?: { width?: number; height?: number };
    width?: number;
    height?: number;
    initialWidth?: number;
    initialHeight?: number;
  }[],
): ElkSizes {
  const out: Record<string, { w: number; h: number }> = {};
  for (const n of nodes) {
    const w = n.measured?.width ?? n.width ?? n.initialWidth;
    const h = n.measured?.height ?? n.height ?? n.initialHeight;
    if (w !== undefined && h !== undefined) out[n.id] = { w, h };
  }
  return out;
}

/** Runs ELK (lazily loaded worker) on the current document and applies the result as one undo entry. */
export async function arrangeDocument(): Promise<void> {
  const { getElk } = await import("./elk-client");
  const state = editorStore.getState();
  const doc = state.doc;
  const positions = await computeArrange(doc, measuredSizes(state.flow.nodes), await getElk());
  // The document may have changed while ELK was running: positions of vanished nodes are ignored
  // by `moveNodes`, anything else is still a sensible layout.
  editorStore.getState().arrange(positions);
}
