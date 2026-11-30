import type { NodeProps } from "@xyflow/react";
import { memo } from "react";
import type { GroupFlowNode } from "@/store";

function GroupNodeImpl({ id, data }: NodeProps<GroupFlowNode>) {
  return (
    <div
      className="ns-group"
      data-testid={`group-node-${id}`}
      style={{ width: "100%", height: "100%" }}
    >
      <div className="ns-group-label">
        {data.group.name}
        <span className="ns-group-kind">{data.group.kind}</span>
      </div>
    </div>
  );
}

export const GroupNode = memo(GroupNodeImpl);
