import {
  Background,
  BackgroundVariant,
  type Connection,
  ConnectionMode,
  Controls,
  type Edge,
  MiniMap,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/style.css";
import { useCallback, useState } from "react";
import { TEMPLATE_MIME } from "@/editor/palette";
import { connectError, editorStore, type FlowEdge, type FlowNode, useEditorStore } from "@/store";
import { CableEdge } from "./cable-edge";
import { LOGICAL_HANDLE } from "./logical-style";
import "./canvas.css";
import { getTemplate } from "@netstack/catalog";
import { requestOrPlace } from "@/editor/place";
import { DeviceNode } from "./device-node";
import { FocusController } from "./focus-controller";
import { GroupNode } from "./group-node";
import { LogicalEdge } from "./logical-edge";
import { PortTooltip } from "./port-tooltip";

const nodeTypes = { device: DeviceNode, group: GroupNode };
const edgeTypes = { cable: CableEdge, logical: LogicalEdge };
const SNAP_GRID: [number, number] = [8, 8];
const CONNECTION_LINE_STYLE = { stroke: "#38bdf8", strokeWidth: 2 };
const FIT_VIEW_OPTIONS = { padding: 0.1 };

const actions = () => editorStore.getState();

function isValidConnection(c: Connection | Edge): boolean {
  if (!c.sourceHandle || !c.targetHandle) return false;
  if (actions().ui.connectionMode === "logical") {
    return (
      c.sourceHandle === LOGICAL_HANDLE &&
      c.targetHandle === LOGICAL_HANDLE &&
      c.source !== c.target
    );
  }
  if (c.sourceHandle === LOGICAL_HANDLE || c.targetHandle === LOGICAL_HANDLE) return false;
  return (
    connectError(
      actions().doc,
      { deviceId: c.source, portId: c.sourceHandle },
      { deviceId: c.target, portId: c.targetHandle },
    ) === null
  );
}

function onConnect(c: Connection) {
  if (!c.sourceHandle || !c.targetHandle) return;
  if (actions().ui.connectionMode === "logical") {
    if (isValidConnection(c)) actions().requestLogical({ a: c.source, b: c.target });
    return;
  }
  const result = actions().connectPorts(
    { deviceId: c.source, portId: c.sourceHandle },
    { deviceId: c.target, portId: c.targetHandle },
  );
  if (!result.ok) return;
  // The inspector shows the new cable with its inferred defaults for review.
  actions().select({ deviceIds: [], linkIds: [result.linkId], logicalLinkIds: [] });
  actions().setNewLink(result.linkId);
}

const minimapColor = (n: { type?: string }) => (n.type === "group" ? "#27272a" : "#52525b");

const dragStop = (nodes: { id: string; position: { x: number; y: number } }[]) =>
  actions().endDrag(nodes.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y })));

export function Canvas() {
  const nodes = useEditorStore((s) => s.flow.nodes);
  const edges = useEditorStore((s) => s.flow.edges);
  const { screenToFlowPosition } = useReactFlow();
  // Initial viewport only: later viewport changes come from the canvas itself.
  const [initial] = useState(() => {
    const { doc, flow } = editorStore.getState();
    return { viewport: doc.views[0].viewport, fit: flow.nodes.length > 0 };
  });

  const onDragOver = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(TEMPLATE_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      const template = getTemplate(e.dataTransfer.getData(TEMPLATE_MIME));
      if (!template) return;
      e.preventDefault();
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      // The point is captured now; the count dialog (if any) places there on confirm.
      requestOrPlace(template, { kind: "point", x: p.x, y: p.y }, () => p);
    },
    [screenToFlowPosition],
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: drop target for palette items
    <div className="h-full w-full" data-testid="canvas" onDragOver={onDragOver} onDrop={onDrop}>
      <ReactFlow<FlowNode, FlowEdge>
        className="ns-flow"
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={(c) => actions().applyNodeChanges(c)}
        onEdgesChange={(c) => actions().applyEdgeChanges(c)}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        connectionMode={ConnectionMode.Loose}
        connectionLineStyle={CONNECTION_LINE_STYLE}
        snapToGrid
        snapGrid={SNAP_GRID}
        onlyRenderVisibleElements
        forceColorMode="dark"
        minZoom={0.05}
        maxZoom={2}
        {...(initial.viewport ? { defaultViewport: initial.viewport } : {})}
        // `fitView` prop waits for every node to be measured, which never happens for culled nodes.
        onInit={(rf) => {
          if (!initial.viewport && initial.fit) rf.fitView({ ...FIT_VIEW_OPTIONS, duration: 0 });
        }}
        onMoveEnd={(_, vp) => actions().setViewport(vp)}
        onNodeDragStart={() => actions().beginDrag()}
        onNodeDragStop={(_, __, dragged) => dragStop(dragged)}
        onSelectionDragStart={() => actions().beginDrag()}
        onSelectionDragStop={(_, dragged) => dragStop(dragged)}
        // Delete / Backspace are handled by the editor's shortcut dispatcher (use-shortcuts.ts), so
        // they behave the same wherever focus is and are ignored while typing.
        deleteKeyCode={null}
        // Cables stay behind devices even when they (or their devices) are selected.
        elevateEdgesOnSelect={false}
      >
        <FocusController />
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeColor={minimapColor} />
      </ReactFlow>
      <PortTooltip />
    </div>
  );
}
