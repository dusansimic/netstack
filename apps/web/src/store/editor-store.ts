import { instantiateTemplate } from "@netstack/catalog/instantiate";
import { resolvePortSets } from "@netstack/catalog/port-sets";
import type {
  Cable,
  Device,
  DeviceType,
  Link,
  NetstackDocument,
  PortRef,
  Problem,
  ViewNodeDisplay,
} from "@netstack/format";
import { createDocument, newId } from "@netstack/format";
import type { EdgeChangeset, NodeChangeset } from "@xyflow/react";
import { produce } from "immer";
import { temporal } from "zundo";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { AddDeviceOptions, ConnectResult, ResizePortsResult } from "./doc-ops";
import * as ops from "./doc-ops";
import {
  docToEdges,
  docToNodes,
  type FlowEdge,
  type FlowNode,
  mergeEdges,
  mergeNodes,
} from "./mapping";
import { selectionForProblem } from "./problems";

export const HISTORY_LIMIT = 200;

export interface Selection {
  deviceIds: string[];
  linkIds: string[];
}
export interface HoverPort {
  deviceId: string;
  portId: string;
  /** Client coordinates of the pointer. */
  x: number;
  y: number;
}
/** Ask the canvas to bring entities into view (nonce makes repeated requests distinct). */
export interface FocusRequest extends Selection {
  nonce: number;
}
/** A pending device placement: the port-count dialog is shown before the device is added. */
export interface PendingPlacement {
  catalogId: string;
  at: { kind: "point"; x: number; y: number } | { kind: "center" };
}
export interface UiState {
  selection: Selection;
  /** Semantic validation result for the current document. */
  problems: Problem[];
  focusRequest: FocusRequest | null;
  /** Link just created by dragging: the inspector shows the cable defaults for review. */
  newLinkId: string | null;
  /** Only "physical" for now; "logical" arrives with logical links. */
  connectionMode: "physical";
  panels: { palette: boolean; inspector: boolean; problems: boolean };
  hoverPort: HoverPort | null;
  /** Placement waiting for the user to choose port counts (null: none). */
  placement: PendingPlacement | null;
  /** Last chosen port counts per catalog id and port set id, used as dialog defaults. */
  lastPortCounts: Record<string, Record<string, number>>;
}
export interface FlowState {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export interface EditorActions {
  // --- doc slice (history tracked) ---
  /** Replaces the document, clears history and rebuilds the flow. */
  loadDocument: (doc: NetstackDocument) => void;
  /**
   * Instantiates `template` (fresh ids, "switch-1" naming) and adds it; returns the device id.
   * `portCounts` maps port set ids to counts (see `instantiateTemplate`).
   */
  addDevice: (
    template: DeviceType,
    position: { x: number; y: number },
    opts?: AddDeviceOptions,
    portCounts?: Record<string, number>,
  ) => string;
  /**
   * Resizes an adjustable port set of a device to `count` (clamped to the set's range) as one
   * history entry. Fails without changes when ports to remove are linked ("ports-in-use").
   */
  resizePortSet: (deviceId: string, setId: string, count: number) => ResizePortsResult;
  updateDevice: (id: string, patch: Partial<Omit<Device, "id">>) => void;
  /** Cascades: hosted devices, links, logical-link endpoints, view nodes/edges. */
  removeDevices: (ids: readonly string[]) => void;
  removeLinks: (ids: readonly string[]) => void;
  /** Devices + links in a single history entry (used by the Delete key). */
  removeEntities: (ids: { deviceIds?: readonly string[]; linkIds?: readonly string[] }) => void;
  /** `cable` omitted: inferred from the connectors; `null`: no cable. */
  connectPorts: (a: PortRef, b: PortRef, cable?: Cable | null) => ConnectResult;
  updateLink: (id: string, patch: Partial<Omit<Link, "id" | "a" | "b">>) => void;
  /** Writes view node positions (creates missing view nodes). One history entry. */
  moveNodes: (positions: Readonly<Record<string, { x: number; y: number }>>) => void;
  /** Not recorded in history. */
  setViewport: (viewport: { x: number; y: number; zoom: number }) => void;
  /** Records the save time in the document without a history entry (the content is unchanged). */
  stampSaved: (updatedAt: string) => void;
  setDocumentName: (name: string) => void;
  updateDocumentMeta: (patch: { name?: string; description?: string | undefined }) => void;
  /** Sets how a device is drawn (faceplate / compact / icon). */
  setDeviceDisplay: (id: string, display: ViewNodeDisplay) => void;
  /** Exchanges the endpoints of a link. */
  swapLink: (id: string) => void;
  /** Copies devices (not links) 40 px down-right and selects the copies; returns their ids. */
  duplicateDevices: (ids: readonly string[]) => string[];
  /** Deletes the current selection (devices cascade) as one history entry. */
  deleteSelection: () => void;
  // --- history ---
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  // --- flow slice (ephemeral) ---
  syncFlowFromDoc: () => void;
  applyNodeChanges: (changes: NodeChangeset<FlowNode>) => void;
  applyEdgeChanges: (changes: EdgeChangeset<FlowEdge>) => void;
  /** Pauses history so a drag is a single entry. */
  beginDrag: () => void;
  /** Resumes history and writes the final positions to the document (one entry). */
  endDrag: (positions: readonly { id: string; x: number; y: number }[]) => void;
  // --- ui slice ---
  select: (selection: Partial<Selection>) => void;
  selectAll: () => void;
  clearSelection: () => void;
  /** Requests the canvas to center on these entities (links bring their endpoint devices). */
  focusEntities: (entities: Partial<Selection>) => void;
  /** Selects what a problem refers to and centers on it. */
  selectProblem: (problem: Pick<Problem, "entityIds">) => void;
  setProblems: (problems: Problem[]) => void;
  /** Marks `id` as the link whose cable defaults the inspector asks to review (null: none). */
  setNewLink: (id: string | null) => void;
  setHoverPort: (hover: HoverPort | null) => void;
  setPanel: (panel: keyof UiState["panels"], open: boolean) => void;
  /** Asks the UI to collect port counts for placing `catalogId`. Not in history. */
  requestPlacement: (placement: PendingPlacement) => void;
  cancelPlacement: () => void;
  /** Remembers the port counts chosen for a catalog id. Not in history. */
  rememberPortCounts: (catalogId: string, counts: Record<string, number>) => void;
}

export interface EditorState extends EditorActions {
  doc: NetstackDocument;
  flow: FlowState;
  ui: UiState;
}

const EMPTY_SELECTION: Selection = { deviceIds: [], linkIds: [] };

/** `ui` with a new selection; the "new link" review ends as soon as something else is selected. */
function withSelection(ui: UiState, selection: Selection): UiState {
  const keepNew =
    ui.newLinkId !== null &&
    selection.deviceIds.length === 0 &&
    selection.linkIds.length === 1 &&
    selection.linkIds[0] === ui.newLinkId;
  return { ...ui, selection, newLinkId: keepNew ? ui.newLinkId : null };
}

function selectionOf(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): Selection {
  return {
    deviceIds: nodes.filter((n) => n.selected && n.type === "device").map((n) => n.id),
    linkIds: edges.filter((e) => e.selected).map((e) => e.id),
  };
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** Does a document change affect what is drawn (not just viewport / metadata)? */
function flowAffected(a: NetstackDocument, b: NetstackDocument): boolean {
  const va = a.views[0];
  const vb = b.views[0];
  return (
    a.devices !== b.devices ||
    a.links !== b.links ||
    a.groups !== b.groups ||
    va.id !== vb.id ||
    va.nodes !== vb.nodes ||
    va.edges !== vb.edges
  );
}

export function createInitialDocument(): NetstackDocument {
  return createDocument("Untitled");
}

export function createEditorStore(initial: NetstackDocument = createInitialDocument()) {
  const store = createStore<EditorState>()(
    temporal(
      (set, get): EditorState => {
        const history = () => store.temporal.getState();

        /** Runs `fn` without recording history (keeps an outer pause, e.g. during a drag). */
        const untracked = (fn: () => void) => {
          const t = history();
          const wasTracking = t.isTracking;
          t.pause();
          try {
            fn();
          } finally {
            if (wasTracking) t.resume();
          }
        };

        /** Applies `recipe` to the document; bumps `updatedAt` only if something changed. */
        const commit = (recipe: (draft: NetstackDocument) => void): boolean => {
          const { doc } = get();
          const next = produce(doc, recipe);
          if (next === doc) return false;
          set({
            doc: produce(next, (d) => {
              d.document.updatedAt = new Date().toISOString();
            }),
          });
          return true;
        };

        return {
          doc: initial,
          flow: { nodes: [], edges: [] },
          ui: {
            selection: EMPTY_SELECTION,
            problems: [],
            focusRequest: null,
            newLinkId: null,
            connectionMode: "physical",
            panels: { palette: true, inspector: true, problems: true },
            hoverPort: null,
            placement: null,
            lastPortCounts: {},
          },

          loadDocument: (doc) => {
            const t = history();
            t.pause();
            set((s) => ({
              doc,
              flow: { nodes: [], edges: [] },
              ui: {
                ...s.ui,
                selection: EMPTY_SELECTION,
                problems: [],
                focusRequest: null,
                newLinkId: null,
                hoverPort: null,
                placement: null,
              },
            }));
            get().syncFlowFromDoc();
            t.clear();
            t.resume();
          },

          addDevice: (template, position, opts, portCounts) => {
            const device = instantiateTemplate(template, {
              existingNames: get().doc.devices.map((d) => d.name),
              newId,
              ...(portCounts ? { portCounts } : {}),
            });
            commit((d) => ops.addDevice(d, device, position, opts));
            return device.id;
          },

          resizePortSet: (deviceId, setId, count) => {
            const device = get().doc.devices.find((d) => d.id === deviceId);
            const set = device ? resolvePortSets(device).find((x) => x.id === setId) : undefined;
            if (!set) return { ok: false, error: "unknown-group" };
            const target = Math.min(set.max, Math.max(set.min, Math.floor(count)));
            const resizes = set.groups.map(({ deviceGroupId, ...g }) => ({
              ...g,
              groupId: deviceGroupId,
              count: target,
            }));
            let result: ResizePortsResult = { ok: false, error: "unknown-device" };
            commit((d) => {
              result = ops.resizePorts(d, deviceId, resizes, newId);
            });
            return result;
          },

          updateDevice: (id, patch) => {
            commit((d) => {
              ops.updateDevice(d, id, patch);
            });
          },

          removeDevices: (ids) => {
            commit((d) => ops.removeDevices(d, ids));
          },
          removeLinks: (ids) => {
            commit((d) => ops.removeLinks(d, ids));
          },
          removeEntities: (ids) => {
            commit((d) => ops.removeEntities(d, ids));
          },

          connectPorts: (a, b, cable) => {
            const id = newId();
            let result: ConnectResult = { ok: false, error: "unknown-port" };
            commit((d) => {
              result = ops.connectPorts(d, a, b, cable, id);
            });
            return result;
          },

          updateLink: (id, patch) => {
            commit((d) => {
              ops.updateLink(d, id, patch);
            });
          },

          moveNodes: (positions) => {
            commit((d) => ops.moveNodes(d, positions));
          },

          setViewport: (viewport) => {
            // View state, not content: no history entry and no `updatedAt` bump.
            untracked(() => {
              set((s) => {
                const doc = produce(s.doc, (d) => ops.setViewport(d, viewport));
                return doc === s.doc ? s : { doc };
              });
            });
          },

          stampSaved: (updatedAt) => {
            untracked(() => {
              set((s) => ({
                doc: produce(s.doc, (d) => {
                  d.document.updatedAt = updatedAt;
                }),
              }));
            });
          },

          setDocumentName: (name) => {
            get().updateDocumentMeta({ name });
          },
          updateDocumentMeta: (patch) => {
            commit((d) => {
              if (patch.name !== undefined && d.document.name !== patch.name)
                d.document.name = patch.name;
              if ("description" in patch) {
                if (!patch.description) delete d.document.description;
                else if (d.document.description !== patch.description)
                  d.document.description = patch.description;
              }
            });
          },
          setDeviceDisplay: (id, display) => {
            commit((d) => {
              ops.setNodeDisplay(d, id, display);
            });
          },
          swapLink: (id) => {
            commit((d) => {
              ops.swapLink(d, id);
            });
          },
          duplicateDevices: (ids) => {
            let created: string[] = [];
            commit((d) => {
              created = ops.duplicateDevices(d, ids, newId);
            });
            if (created.length > 0) get().select({ deviceIds: created, linkIds: [] });
            return created;
          },
          deleteSelection: () => {
            const { deviceIds, linkIds } = get().ui.selection;
            if (deviceIds.length === 0 && linkIds.length === 0) return;
            get().removeEntities({ deviceIds, linkIds });
          },

          undo: () => {
            const viewport = get().doc.views[0].viewport;
            history().undo();
            // The viewport is view state, not history: keep the current one.
            if (viewport) {
              untracked(() => {
                set((s) => ({ doc: produce(s.doc, (d) => ops.setViewport(d, viewport)) }));
              });
            }
          },
          redo: () => {
            const viewport = get().doc.views[0].viewport;
            history().redo();
            if (viewport) {
              untracked(() => {
                set((s) => ({ doc: produce(s.doc, (d) => ops.setViewport(d, viewport)) }));
              });
            }
          },
          canUndo: () => history().pastStates.length > 0,
          canRedo: () => history().futureStates.length > 0,

          syncFlowFromDoc: () => {
            const { doc, flow, ui } = get();
            const nodes = mergeNodes(flow.nodes, docToNodes(doc));
            const edges = mergeEdges(flow.edges, docToEdges(doc));
            const deviceIds = new Set(nodes.filter((n) => n.type === "device").map((n) => n.id));
            const linkIds = new Set(edges.map((e) => e.id));
            const selection: Selection = {
              deviceIds: ui.selection.deviceIds.filter((id) => deviceIds.has(id)),
              linkIds: ui.selection.linkIds.filter((id) => linkIds.has(id)),
            };
            set({
              flow: { nodes, edges },
              ui:
                sameIds(selection.deviceIds, ui.selection.deviceIds) &&
                sameIds(selection.linkIds, ui.selection.linkIds)
                  ? ui
                  : withSelection(ui, selection),
            });
          },

          applyNodeChanges: (changes) => {
            for (const c of changes.getByType("remove")) changes.remove(c);
            const hasSelect = changes.getByType("select").length > 0;
            const { flow, ui } = get();
            const nodes = changes.applyTo(flow.nodes);
            set({
              flow: { ...flow, nodes },
              ...(hasSelect ? { ui: withSelection(ui, selectionOf(nodes, flow.edges)) } : {}),
            });
          },
          applyEdgeChanges: (changes) => {
            for (const c of changes.getByType("remove")) changes.remove(c);
            const hasSelect = changes.getByType("select").length > 0;
            const { flow, ui } = get();
            const edges = changes.applyTo(flow.edges);
            set({
              flow: { ...flow, edges },
              ...(hasSelect ? { ui: withSelection(ui, selectionOf(flow.nodes, edges)) } : {}),
            });
          },

          beginDrag: () => {
            history().pause();
          },
          endDrag: (positions) => {
            history().resume();
            const record: Record<string, { x: number; y: number }> = {};
            for (const p of positions) record[p.id] = { x: p.x, y: p.y };
            get().moveNodes(record);
          },

          select: (selection) => {
            const { flow, ui } = get();
            const next: Selection = {
              deviceIds: selection.deviceIds ?? ui.selection.deviceIds,
              linkIds: selection.linkIds ?? ui.selection.linkIds,
            };
            const dev = new Set(next.deviceIds);
            const lnk = new Set(next.linkIds);
            const nodes = flow.nodes.map((n) =>
              !!n.selected === (n.type === "device" && dev.has(n.id))
                ? n
                : ({ ...n, selected: n.type === "device" && dev.has(n.id) } as FlowNode),
            );
            const edges = flow.edges.map((e) =>
              !!e.selected === lnk.has(e.id) ? e : { ...e, selected: lnk.has(e.id) },
            );
            set({ flow: { nodes, edges }, ui: withSelection(ui, next) });
          },
          selectAll: () => {
            const { flow } = get();
            get().select({
              deviceIds: flow.nodes.filter((n) => n.type === "device").map((n) => n.id),
              linkIds: flow.edges.map((e) => e.id),
            });
          },
          clearSelection: () => {
            get().select({ deviceIds: [], linkIds: [] });
          },
          focusEntities: (entities) => {
            set((s) => ({
              ui: {
                ...s.ui,
                focusRequest: {
                  deviceIds: entities.deviceIds ?? [],
                  linkIds: entities.linkIds ?? [],
                  nonce: (s.ui.focusRequest?.nonce ?? 0) + 1,
                },
              },
            }));
          },
          selectProblem: (problem) => {
            const selection = selectionForProblem(get().doc, problem);
            if (selection.deviceIds.length === 0 && selection.linkIds.length === 0) return;
            get().select(selection);
            get().focusEntities(selection);
          },
          setProblems: (problems) => {
            set((s) => ({ ui: { ...s.ui, problems } }));
          },
          setNewLink: (id) => {
            set((s) => ({ ui: { ...s.ui, newLinkId: id } }));
          },
          setHoverPort: (hover) => {
            set((s) => ({ ui: { ...s.ui, hoverPort: hover } }));
          },
          setPanel: (panel, open) => {
            set((s) => ({ ui: { ...s.ui, panels: { ...s.ui.panels, [panel]: open } } }));
          },
          requestPlacement: (placement) => {
            set((s) => ({ ui: { ...s.ui, placement } }));
          },
          cancelPlacement: () => {
            set((s) => ({ ui: { ...s.ui, placement: null } }));
          },
          rememberPortCounts: (catalogId, counts) => {
            set((s) => ({
              ui: {
                ...s.ui,
                lastPortCounts: { ...s.ui.lastPortCounts, [catalogId]: { ...counts } },
              },
            }));
          },
        };
      },
      {
        limit: HISTORY_LIMIT,
        // Only the document is history; flow and ui are ephemeral.
        partialize: (s) => ({ doc: s.doc }),
        equality: (past, current) => past.doc === current.doc,
      },
    ),
  );

  // Any document change (action, undo, redo, load) rebuilds the flow elements.
  store.subscribe((state, prev) => {
    if (state.doc !== prev.doc && flowAffected(prev.doc, state.doc)) state.syncFlowFromDoc();
  });
  store.getState().syncFlowFromDoc();
  return store;
}

export type EditorStore = ReturnType<typeof createEditorStore>;
export type { StoreApi };
