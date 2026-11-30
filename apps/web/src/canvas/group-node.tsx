import { type NodeProps, NodeResizer } from "@xyflow/react";
import { memo, useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { editorStore, type GroupFlowNode, useEditorStore } from "@/store";

export const GROUP_MIN_WIDTH = 160;
export const GROUP_MIN_HEIGHT = 100;

/** Rack units occupied by devices in the rack, with their names, for the ruler. */
function RackRuler({ id, heightU }: { id: string; heightU: number }) {
  const devices = useEditorStore((s) => s.doc.devices);
  const occupant = useMemo(() => {
    const by = new Map<number, string[]>();
    for (const d of devices) {
      if (d.rack?.groupId !== id) continue;
      for (let u = d.rack.uStart; u < d.rack.uStart + d.rack.uHeight; u++) {
        by.set(u, [...(by.get(u) ?? []), d.name]);
      }
    }
    return by;
  }, [devices, id]);
  const slots = Array.from({ length: heightU }, (_, i) => i + 1);
  return (
    <div className="ns-rack-ruler" data-testid={`rack-ruler-${id}`}>
      {slots.map((u) => {
        const names = occupant.get(u);
        return (
          <div
            key={u}
            className="ns-rack-slot"
            data-occupied={names ? "true" : "false"}
            data-testid={`rack-slot-${id}-${u}`}
            title={names ? `U${u}: ${names.join(", ")}` : `U${u}`}
          >
            {u}
          </div>
        );
      })}
    </div>
  );
}

function GroupNodeImpl({ id, data, selected }: NodeProps<GroupFlowNode>) {
  const { group } = data;
  const heightU = group.kind === "rack" ? Math.max(0, Math.floor(group.heightU ?? 0)) : 0;
  return (
    <div
      className="ns-group"
      data-kind={group.kind}
      data-selected={selected ? "true" : "false"}
      data-testid={`group-node-${id}`}
      style={{ width: "100%", height: "100%" }}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={GROUP_MIN_WIDTH}
        minHeight={GROUP_MIN_HEIGHT}
        lineClassName="ns-resize-line"
        handleClassName="ns-resize-handle"
        onResizeEnd={(_, p) =>
          editorStore.getState().resizeNode(id, {
            width: Math.round(p.width),
            height: Math.round(p.height),
            x: Math.round(p.x),
            y: Math.round(p.y),
          })
        }
      />
      <div className="ns-group-label">
        <span className="ns-group-name" data-testid={`group-name-${id}`}>
          {group.name}
        </span>
        <Badge variant="outline" className="ns-group-kind">
          {group.kind}
        </Badge>
      </div>
      {heightU > 0 && <RackRuler id={id} heightU={heightU} />}
    </div>
  );
}

export const GroupNode = memo(GroupNodeImpl);
