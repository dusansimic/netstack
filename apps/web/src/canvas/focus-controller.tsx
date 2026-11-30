import { useReactFlow } from "@xyflow/react";
import { useEffect } from "react";
import { editorStore, useEditorStore } from "@/store";

/** Centers the viewport on the entities of `ui.focusRequest` (problem click, search, peer click). */
export function FocusController() {
  const request = useEditorStore((s) => s.ui.focusRequest);
  const { fitView } = useReactFlow();
  const nonce = request?.nonce;

  // biome-ignore lint/correctness/useExhaustiveDependencies: one fit per request nonce
  useEffect(() => {
    const req = editorStore.getState().ui.focusRequest;
    if (!req) return;
    const { doc } = editorStore.getState();
    const ids = new Set([...req.deviceIds, ...req.groupIds]);
    for (const id of req.linkIds) {
      const link = doc.links.find((l) => l.id === id);
      if (link) {
        ids.add(link.a.deviceId);
        ids.add(link.b.deviceId);
      }
    }
    for (const id of req.logicalLinkIds) {
      const link = doc.logicalLinks.find((l) => l.id === id);
      for (const e of link?.endpoints ?? []) ids.add(e.deviceId);
    }
    if (ids.size === 0) return;
    void fitView({ nodes: [...ids].map((id) => ({ id })), padding: 0.4, maxZoom: 1, duration: 0 });
  }, [nonce]);
  return null;
}
