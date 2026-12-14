import { resolveCatalogId } from "@netstack/catalog";
import { applyModelChange, type ModelChangeOverrides } from "@netstack/catalog/change-model";
import { instantiateTemplate } from "@netstack/catalog/instantiate";
import { resolvePortSets } from "@netstack/catalog/port-sets";
import type {
  Cable,
  Device,
  DeviceType,
  Group,
  GroupKind,
  IpAddress,
  IpRange,
  Link,
  LogicalLink,
  NetstackDocument,
  Network,
  PortRef,
  Problem,
  ViewNodeDisplay,
} from "@netstack/format";
import { createDocument, newId } from "@netstack/format";
import type { EdgeChangeset, NodeChangeset } from "@xyflow/react";
import { produce } from "immer";
import { temporal } from "zundo";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { DragMove } from "@/canvas/drop";
import type {
  AddDeviceOptions,
  AddGroupOptions,
  ConnectResult,
  NewLogicalLink,
  NodeSizes,
  ResizePortsResult,
} from "./doc-ops";
import * as ops from "./doc-ops";
import {
  extractFragment,
  type Fragment,
  isEmptyFragment,
  PASTE_OFFSET,
  type PasteResult,
  pasteFragment,
} from "./fragment";
import {
  docToFlowEdges,
  docToNodes,
  edgeEntity,
  type FlowEdge,
  type FlowNode,
  type Layer,
  mergeEdges,
  mergeNodes,
} from "./mapping";
import * as netOps from "./network-ops";
import { networkIdForProblem, selectionForProblem } from "./problems";

export const HISTORY_LIMIT = 200;

export interface Selection {
  deviceIds: string[];
  /** Physical links (cables). */
  linkIds: string[];
  logicalLinkIds: string[];
  /** Groups (sites, rooms, racks...). */
  groupIds: string[];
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
export type ConnectionMode = "physical" | "logical";
/** What fills the main area of the editor: the diagram or the tables. */
export type MainView = "canvas" | "tables";
/** A logical connection drawn on the canvas, waiting for the dialog to choose its details. */
export interface PendingLogical {
  a: string;
  b: string;
}
/** A drag that takes hosted devices out of their host, waiting for the user to confirm. */
export interface PendingDetach {
  moves: DragMove[];
  sizes: NodeSizes;
}
/** The Networks manager dialog: open or not, and which network it shows. */
export interface NetworksDialogState {
  open: boolean;
  networkId: string | null;
}
export interface UiState {
  selection: Selection;
  /** Semantic validation result for the current document. */
  problems: Problem[];
  focusRequest: FocusRequest | null;
  /** Link just created by dragging: the inspector shows the cable defaults for review. */
  newLinkId: string | null;
  /** What dragging between handles creates: cables (port handles) or logical links. */
  connectionMode: ConnectionMode;
  panels: { palette: boolean; inspector: boolean; problems: boolean };
  hoverPort: HoverPort | null;
  /** Placement waiting for the user to choose port counts (null: none). */
  placement: PendingPlacement | null;
  /** Last chosen port counts per catalog id and port set id, used as dialog defaults. */
  lastPortCounts: Record<string, Record<string, number>>;
  /** Logical connection waiting for the user to choose kind and details (null: none). */
  pendingLogical: PendingLogical | null;
  /** Drag out of a host waiting for confirmation (null: none). */
  pendingDetach: PendingDetach | null;
  /** Canvas or tables in the main area (the canvas stays mounted while tables show). */
  mainView: MainView;
  /** Active tab of the tables view (id of a `TableDef`). */
  tablesTab: string;
  /** Networks manager dialog. */
  networksDialog: NetworksDialogState;
  /** Draw cables in the color of their VLAN network (view option, not saved). */
  vlanColors: boolean;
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
  /**
   * Changes the model of a device to catalog entry `catalogId` as ONE history entry (see
   * `applyModelChange`): ports are mapped (`overrides`: old port id to new port index, or null),
   * cables on unmapped ports are removed. Returns false, changing nothing, for unknown ids, virtual
   * devices or an invalid mapping.
   */
  changeDeviceModel: (
    deviceId: string,
    catalogId: string,
    overrides?: ModelChangeOverrides,
  ) => boolean;
  updateDevice: (id: string, patch: Partial<Omit<Device, "id">>) => void;
  /** Cascades: hosted devices, links, logical-link endpoints, view nodes/edges. */
  removeDevices: (ids: readonly string[]) => void;
  removeLinks: (ids: readonly string[]) => void;
  /** Devices + links + logical links in a single history entry (used by the Delete key). */
  removeEntities: (ids: {
    deviceIds?: readonly string[];
    linkIds?: readonly string[];
    logicalLinkIds?: readonly string[];
    groupIds?: readonly string[];
  }) => void;
  /**
   * Adds a group of `kind` with a unique "room-1" style name and a view node of the given size;
   * returns its id. A rack gets 42 U by default.
   */
  addGroup: (
    kind: GroupKind,
    position: { x: number; y: number },
    opts: AddGroupOptions & { name?: string },
  ) => string;
  updateGroup: (id: string, patch: Partial<Omit<Group, "id">>) => void;
  /** Changes a group's kind and converts its members between rack placements and groupId. */
  changeGroupKind: (id: string, kind: GroupKind) => void;
  /** Puts a device into a non-rack group (null: none); moves its node. Not for hosted devices. */
  setDeviceGroup: (deviceId: string, groupId: string | null) => void;
  /** Mounts / edits the rack placement of a device (see `setDeviceRack`). */
  setDeviceRack: (deviceId: string, edit: ops.RackEdit) => void;
  /** Removes groups but keeps their contents (see `removeEntities`). */
  removeGroups: (ids: readonly string[]) => void;
  /** Resizes a view node (one history entry); `x` / `y` move it when resized from the top / left. */
  resizeNode: (
    ref: string,
    rect: { width: number; height: number; x?: number; y?: number },
  ) => void;
  /** Takes a hosted device out of its host (one history entry). */
  detachFromHost: (deviceId: string, sizes?: NodeSizes) => void;
  /** Adds a logical link (one history entry); returns its id, or null when the spec is invalid. */
  addLogicalLink: (spec: NewLogicalLink) => string | null;
  updateLogicalLink: (id: string, patch: Partial<Omit<LogicalLink, "id">>) => void;
  removeLogicalLinks: (ids: readonly string[]) => void;
  /** Shows or hides a layer of the view (undoable, saved in the document). */
  setLayer: (layer: Layer, visible: boolean) => void;
  /** `cable` omitted: inferred from the connectors; `null`: no cable. */
  connectPorts: (a: PortRef, b: PortRef, cable?: Cable | null) => ConnectResult;
  updateLink: (id: string, patch: Partial<Omit<Link, "id" | "a" | "b">>) => void;
  /** Writes view node positions (creates missing view nodes). One history entry. */
  moveNodes: (positions: Readonly<Record<string, { x: number; y: number }>>) => void;
  /**
   * Applies an auto-layout ("Arrange"): writes the root node positions as ONE history entry and
   * asks the canvas to fit them all into view.
   */
  arrange: (positions: Readonly<Record<string, { x: number; y: number }>>) => void;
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
  /**
   * Copies devices 40 px down-right (plus the cables between them and what they host) and selects
   * the copies; returns the ids of the copies of `ids`, in that order. Same as copy + paste in place.
   */
  duplicateDevices: (ids: readonly string[]) => string[];
  /** Duplicates the whole selection (devices, groups with their contents) in place. */
  duplicateSelection: () => void;
  /** The fragment the current selection stands for, or null when nothing copyable is selected. */
  copySelection: () => Fragment | null;
  /** Copy + delete of the selection as one history entry; returns the cut fragment. */
  cutSelection: () => Fragment | null;
  /**
   * Pastes `fragment` as one history entry and selects the pasted root nodes. `at` is the flow
   * position of the fragment's top-left corner, else the copy lands `offset` px (default 40)
   * down-right of the original. Returns null when nothing was pasted.
   */
  paste: (fragment: Fragment, at?: { x: number; y: number }, offset?: number) => PasteResult | null;
  /** Deletes the current selection (devices cascade) as one history entry. */
  deleteSelection: () => void;
  // --- networks, VLANs and IPAM (one history entry each) ---
  /** Adds a network (unique "network-1" name unless given); returns its id. */
  addNetwork: (partial?: Partial<Omit<Network, "id" | "addresses" | "ranges">>) => string;
  updateNetwork: (id: string, patch: netOps.NetworkPatch) => void;
  /** Removes networks and clears every reference to them (port VLANs, management, logical links). */
  removeNetworks: (ids: readonly string[]) => void;
  /** Adds an IPAM address to a network; returns its id, or null for an unknown network. */
  addAddress: (networkId: string, partial: Omit<IpAddress, "id">) => string | null;
  updateAddress: (id: string, patch: Partial<Omit<IpAddress, "id">>) => void;
  removeAddresses: (ids: readonly string[]) => void;
  addRange: (networkId: string, partial: Omit<IpRange, "id">) => string | null;
  updateRange: (id: string, patch: Partial<Omit<IpRange, "id">>) => void;
  removeRanges: (ids: readonly string[]) => void;
  /** Sets VLAN membership of several ports of a device at once. */
  setPortVlans: (deviceId: string, portIds: readonly string[], edit: netOps.PortVlanEdit) => void;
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
  /**
   * Resumes history and writes a finished drag as ONE entry: positions, container changes
   * (groupId / rack / hostId / parentId, see `reparentNode`) and hosts grown to fit their guests.
   */
  commitDrag: (moves: readonly DragMove[], sizes: NodeSizes) => void;
  /** Resumes history and asks the user to confirm moves that detach guests from their host. */
  requestDetach: (moves: readonly DragMove[], sizes: NodeSizes) => void;
  confirmDetach: () => void;
  /** Drops the pending detach and puts the nodes back where the document has them. */
  cancelDetach: () => void;
  // --- ui slice ---
  select: (selection: Partial<Selection>) => void;
  selectAll: () => void;
  clearSelection: () => void;
  /** Requests the canvas to center on these entities (links bring their endpoint devices). */
  focusEntities: (entities: Partial<Selection>) => void;
  /** Selects what a problem refers to and centers on it. */
  selectProblem: (problem: Pick<Problem, "entityIds" | "path">) => void;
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
  setConnectionMode: (mode: ConnectionMode) => void;
  /** Opens the logical link dialog for a connection between two devices. Not in history. */
  requestLogical: (pending: PendingLogical) => void;
  cancelLogical: () => void;
  /** Switches between the canvas and the tables. Not in history. */
  setMainView: (view: MainView) => void;
  setTablesTab: (tab: string) => void;
  /** Opens the Networks manager, optionally on a network. Not in history. */
  openNetworks: (networkId?: string | null) => void;
  closeNetworks: () => void;
  /** Shows or hides the Networks manager; `networkId` selects a network in it. */
  setNetworksDialog: (dialog: Partial<NetworksDialogState>) => void;
  /** Colors cables by VLAN network. Not in history, not saved. */
  setVlanColors: (on: boolean) => void;
}

export interface EditorState extends EditorActions {
  doc: NetstackDocument;
  flow: FlowState;
  ui: UiState;
}

const EMPTY_SELECTION: Selection = { deviceIds: [], linkIds: [], logicalLinkIds: [], groupIds: [] };

const isEmptySelection = (s: Selection) =>
  s.deviceIds.length === 0 &&
  s.linkIds.length === 0 &&
  s.logicalLinkIds.length === 0 &&
  s.groupIds.length === 0;

const sameSelection = (a: Selection, b: Selection) =>
  sameIds(a.deviceIds, b.deviceIds) &&
  sameIds(a.linkIds, b.linkIds) &&
  sameIds(a.logicalLinkIds, b.logicalLinkIds) &&
  sameIds(a.groupIds, b.groupIds);

/** Ids of entities that are currently hidden (a layer is off); a logical link when all its edges are. */
function hiddenIds(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): Selection {
  const shown = new Set<string>();
  const hiddenLogical = new Set<string>();
  const hiddenLinks: string[] = [];
  for (const e of edges) {
    const entity = edgeEntity(e);
    if (entity.kind === "link") {
      if (e.hidden) hiddenLinks.push(entity.id);
    } else if (e.hidden) hiddenLogical.add(entity.id);
    else shown.add(entity.id);
  }
  return {
    deviceIds: nodes.filter((n) => n.hidden).map((n) => n.id),
    linkIds: hiddenLinks,
    logicalLinkIds: [...hiddenLogical].filter((id) => !shown.has(id)),
    groupIds: [],
  };
}

/** `selection` without the entities that are hidden. */
function withoutHidden(
  nodes: readonly FlowNode[],
  edges: readonly FlowEdge[],
  selection: Selection,
): Selection {
  const hidden = hiddenIds(nodes, edges);
  const drop = (ids: string[], gone: string[]) => {
    if (gone.length === 0) return ids;
    const set = new Set(gone);
    return ids.filter((id) => !set.has(id));
  };
  return {
    deviceIds: drop(selection.deviceIds, hidden.deviceIds),
    linkIds: drop(selection.linkIds, hidden.linkIds),
    logicalLinkIds: drop(selection.logicalLinkIds, hidden.logicalLinkIds),
    groupIds: selection.groupIds,
  };
}

/** Flags every edge of a selected link as selected (a star logical link has several edges). */
function edgesWithSelection(edges: readonly FlowEdge[], selection: Selection): FlowEdge[] {
  const lnk = new Set(selection.linkIds);
  const logical = new Set(selection.logicalLinkIds);
  return edges.map((e) => {
    const entity = edgeEntity(e);
    const on = (entity.kind === "logical" ? logical : lnk).has(entity.id);
    return !!e.selected === on ? e : { ...e, selected: on };
  });
}

/** `ui` with a new selection; the "new link" review ends as soon as something else is selected. */
function withSelection(ui: UiState, selection: Selection): UiState {
  const keepNew =
    ui.newLinkId !== null &&
    selection.deviceIds.length === 0 &&
    selection.logicalLinkIds.length === 0 &&
    selection.groupIds.length === 0 &&
    selection.linkIds.length === 1 &&
    selection.linkIds[0] === ui.newLinkId;
  return { ...ui, selection, newLinkId: keepNew ? ui.newLinkId : null };
}

function selectionOf(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): Selection {
  const linkIds: string[] = [];
  const logicalLinkIds = new Set<string>();
  for (const e of edges) {
    if (!e.selected) continue;
    const entity = edgeEntity(e);
    if (entity.kind === "logical") logicalLinkIds.add(entity.id);
    else linkIds.push(entity.id);
  }
  return {
    deviceIds: nodes.filter((n) => n.selected && n.type === "device").map((n) => n.id),
    linkIds,
    logicalLinkIds: [...logicalLinkIds],
    groupIds: nodes.filter((n) => n.selected && n.type === "group").map((n) => n.id),
  };
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

function withNodeSelection(nodes: FlowNode[], selection: Selection): FlowNode[] {
  const dev = new Set(selection.deviceIds);
  const grp = new Set(selection.groupIds);
  return nodes.map((n) => {
    const on = n.type === "device" ? dev.has(n.id) : grp.has(n.id);
    return !!n.selected === on ? n : ({ ...n, selected: on } as FlowNode);
  });
}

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
    va.edges !== vb.edges ||
    a.logicalLinks !== b.logicalLinks ||
    va.layers !== vb.layers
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

        /** Drops dialogs waiting on an answer (a drag out of a host, a logical link). */
        const clearPending = () => {
          const { pendingDetach, pendingLogical } = get().ui;
          if (!pendingDetach && !pendingLogical) return;
          set((s) => ({ ui: { ...s.ui, pendingDetach: null, pendingLogical: null } }));
          // A pending detach leaves dragged positions in the flow: put them back.
          if (pendingDetach) get().syncFlowFromDoc();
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
            pendingLogical: null,
            pendingDetach: null,
            mainView: "canvas",
            tablesTab: "devices",
            networksDialog: { open: false, networkId: null },
            vlanColors: false,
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
                pendingLogical: null,
                pendingDetach: null,
                mainView: "canvas",
                networksDialog: { open: false, networkId: null },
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

          changeDeviceModel: (deviceId, catalogId, overrides = {}) => {
            const { doc } = get();
            const device = doc.devices.find((d) => d.id === deviceId);
            const template = resolveCatalogId(catalogId)?.template;
            if (!device || device.virtual || !template) return false;
            const result = applyModelChange(device, template, doc, overrides, { newId });
            if (!result.ok) return false;
            const removed = new Set(result.plan.effects.removedLinkIds);
            commit((d) => {
              const index = d.devices.findIndex((x) => x.id === deviceId);
              if (index < 0) return;
              d.devices[index] = result.device;
              d.links = result.links;
              d.logicalLinks = result.logicalLinks;
              d.networks = result.networks;
              if (removed.size === 0) return;
              for (const view of d.views) {
                if (!view.edges?.some((e) => removed.has(e.ref))) continue;
                const edges = view.edges.filter((e) => !removed.has(e.ref));
                if (edges.length > 0) view.edges = edges;
                else delete view.edges;
              }
            });
            return true;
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

          addGroup: (kind, position, opts) => {
            const id = newId();
            const { name: wanted, ...geometry } = opts;
            const taken = new Set(get().doc.groups.map((g) => g.name));
            const stem = kind.replace(/^x-/, "");
            let n = 1;
            while (taken.has(`${stem}-${n}`)) n++;
            const group: Group = {
              id,
              kind,
              name: wanted ?? `${stem}-${n}`,
              ...(kind === "rack" ? { heightU: 42 } : {}),
            };
            commit((d) => ops.addGroup(d, group, position, geometry));
            return id;
          },
          updateGroup: (id, patch) => {
            commit((d) => {
              ops.updateGroup(d, id, patch);
            });
          },
          changeGroupKind: (id, kind) => {
            commit((d) => {
              ops.changeGroupKind(d, id, kind);
            });
          },
          setDeviceGroup: (deviceId, groupId) => {
            commit((d) => {
              ops.setDeviceGroup(d, deviceId, groupId);
            });
          },
          setDeviceRack: (deviceId, edit) => {
            commit((d) => {
              ops.setDeviceRack(d, deviceId, edit);
            });
          },
          removeGroups: (ids) => {
            commit((d) => ops.removeGroups(d, ids));
          },
          resizeNode: (ref, rect) => {
            commit((d) => {
              ops.resizeNode(d, ref, rect);
            });
          },
          detachFromHost: (deviceId, sizes) => {
            commit((d) => {
              ops.detachFromHost(d, deviceId, sizes);
            });
          },

          addLogicalLink: (spec) => {
            const id = newId();
            let ok = false;
            commit((d) => {
              ok = ops.addLogicalLink(d, spec, id);
            });
            return ok ? id : null;
          },
          updateLogicalLink: (id, patch) => {
            commit((d) => {
              ops.updateLogicalLink(d, id, patch);
            });
          },
          removeLogicalLinks: (ids) => {
            commit((d) => ops.removeLogicalLinks(d, ids));
          },
          setLayer: (layer, visible) => {
            commit((d) => ops.setLayer(d, layer, visible));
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

          arrange: (positions) => {
            const refs = Object.keys(positions);
            if (refs.length === 0) return;
            commit((d) => ops.moveNodes(d, positions));
            const { doc } = get();
            get().focusEntities({
              deviceIds: doc.devices.filter((d) => refs.includes(d.id)).map((d) => d.id),
              groupIds: doc.groups.filter((g) => refs.includes(g.id)).map((g) => g.id),
            });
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
            const fragment = extractFragment(get().doc, { deviceIds: ids, groupIds: [] });
            const result = get().paste(fragment);
            if (!result) return [];
            return ids.flatMap((id) => {
              const copy = result.deviceIdMap.get(id);
              return copy ? [copy] : [];
            });
          },
          duplicateSelection: () => {
            const fragment = get().copySelection();
            if (fragment) get().paste(fragment);
          },
          copySelection: () => {
            const { deviceIds, groupIds } = get().ui.selection;
            const fragment = extractFragment(get().doc, { deviceIds, groupIds });
            return isEmptyFragment(fragment) ? null : fragment;
          },
          cutSelection: () => {
            const fragment = get().copySelection();
            if (!fragment) return null;
            get().removeEntities({
              deviceIds: fragment.devices.map((d) => d.id),
              groupIds: fragment.groups.map((g) => g.id),
              linkIds: fragment.links.map((l) => l.id),
              logicalLinkIds: fragment.logicalLinks.map((l) => l.id),
            });
            return fragment;
          },
          paste: (fragment, at, offset = PASTE_OFFSET) => {
            const out: { result?: PasteResult } = {};
            commit((d) => {
              out.result = pasteFragment(d, fragment, { newId, ...(at ? { at } : { offset }) });
            });
            const result = out.result;
            if (!result || result.deviceIds.length + result.groupIds.length === 0) return null;
            get().select({
              deviceIds: result.rootDeviceIds,
              groupIds: result.rootGroupIds,
              linkIds: [],
              logicalLinkIds: [],
            });
            return result;
          },
          deleteSelection: () => {
            const selection = get().ui.selection;
            if (isEmptySelection(selection)) return;
            get().removeEntities(selection);
          },

          addNetwork: (partial = {}) => {
            const id = newId();
            commit((d) => {
              const network: Network = {
                ...partial,
                id,
                name: partial.name?.trim() || netOps.defaultNetworkName(d),
              };
              netOps.addNetwork(d, network);
            });
            return id;
          },
          updateNetwork: (id, patch) => {
            commit((d) => {
              netOps.updateNetwork(d, id, patch);
            });
          },
          removeNetworks: (ids) => {
            commit((d) => netOps.removeNetworks(d, ids));
          },
          addAddress: (networkId, partial) => {
            const id = newId();
            let ok = false;
            commit((d) => {
              ok = netOps.addAddress(d, networkId, { ...partial, id });
            });
            return ok ? id : null;
          },
          updateAddress: (id, patch) => {
            commit((d) => {
              netOps.updateAddress(d, id, patch);
            });
          },
          removeAddresses: (ids) => {
            commit((d) => netOps.removeAddresses(d, ids));
          },
          addRange: (networkId, partial) => {
            const id = newId();
            let ok = false;
            commit((d) => {
              ok = netOps.addRange(d, networkId, { ...partial, id });
            });
            return ok ? id : null;
          },
          updateRange: (id, patch) => {
            commit((d) => {
              netOps.updateRange(d, id, patch);
            });
          },
          removeRanges: (ids) => {
            commit((d) => netOps.removeRanges(d, ids));
          },
          setPortVlans: (deviceId, portIds, edit) => {
            commit((d) => {
              netOps.setPortVlans(d, deviceId, portIds, edit);
            });
          },

          undo: () => {
            const viewport = get().doc.views[0].viewport;
            clearPending();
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
            clearPending();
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
            const edges = mergeEdges(flow.edges, docToFlowEdges(doc));
            const deviceIds = new Set(nodes.filter((n) => n.type === "device").map((n) => n.id));
            const groupIds = new Set(nodes.filter((n) => n.type === "group").map((n) => n.id));
            const linkIds = new Set<string>();
            const logicalIds = new Set<string>();
            for (const e of edges) {
              const entity = edgeEntity(e);
              (entity.kind === "logical" ? logicalIds : linkIds).add(entity.id);
            }
            // Gone or hidden (layer off) entities leave the selection.
            const selection = withoutHidden(nodes, edges, {
              deviceIds: ui.selection.deviceIds.filter((id) => deviceIds.has(id)),
              linkIds: ui.selection.linkIds.filter((id) => linkIds.has(id)),
              logicalLinkIds: ui.selection.logicalLinkIds.filter((id) => logicalIds.has(id)),
              groupIds: ui.selection.groupIds.filter((id) => groupIds.has(id)),
            });
            const changed = !sameSelection(selection, ui.selection);
            set({
              flow: {
                nodes: changed ? withNodeSelection(nodes, selection) : nodes,
                edges: changed ? edgesWithSelection(edges, selection) : edges,
              },
              ui: changed ? withSelection(ui, selection) : ui,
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
            const applied = changes.applyTo(flow.edges);
            if (!hasSelect) {
              set({ flow: { ...flow, edges: applied } });
              return;
            }
            const selection = selectionOf(flow.nodes, applied);
            set({
              flow: { ...flow, edges: edgesWithSelection(applied, selection) },
              ui: withSelection(ui, selection),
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
          commitDrag: (moves, sizes) => {
            try {
              history().resume();
              commit((d) => {
                const positions: Record<string, { x: number; y: number }> = {};
                const reparent: DragMove[] = [];
                for (const m of moves) {
                  if (m.parent === undefined) positions[m.id] = { x: m.x, y: m.y };
                  else reparent.push(m);
                }
                for (const m of reparent) {
                  const ok = ops.reparentNode(
                    d,
                    m.id,
                    m.parent ?? null,
                    { x: m.ax, y: m.ay },
                    { sizes },
                  );
                  if (!ok) positions[m.id] = { x: m.x, y: m.y };
                }
                ops.moveNodes(d, positions);
                // Guests dragged within their host may stick out: the host grows to fit.
                for (const id of Object.keys(positions)) {
                  const hostId = d.devices.find((x) => x.id === id)?.hostId;
                  if (hostId) ops.growHostToFit(d, hostId, sizes);
                }
              });
            } finally {
              history().resume();
              // Positions are also in the flow: bring it back in line with the document.
              get().syncFlowFromDoc();
            }
          },
          requestDetach: (moves, sizes) => {
            history().resume();
            set((s) => ({ ui: { ...s.ui, pendingDetach: { moves: [...moves], sizes } } }));
          },
          confirmDetach: () => {
            const pending = get().ui.pendingDetach;
            if (!pending) return;
            set((s) => ({ ui: { ...s.ui, pendingDetach: null } }));
            get().commitDrag(pending.moves, pending.sizes);
          },
          cancelDetach: () => {
            if (!get().ui.pendingDetach) return;
            set((s) => ({ ui: { ...s.ui, pendingDetach: null } }));
            get().syncFlowFromDoc();
          },

          select: (selection) => {
            const { flow, ui } = get();
            const next = withoutHidden(flow.nodes, flow.edges, {
              deviceIds: selection.deviceIds ?? ui.selection.deviceIds,
              linkIds: selection.linkIds ?? ui.selection.linkIds,
              logicalLinkIds: selection.logicalLinkIds ?? ui.selection.logicalLinkIds,
              groupIds: selection.groupIds ?? ui.selection.groupIds,
            });
            set({
              flow: {
                nodes: withNodeSelection(flow.nodes, next),
                edges: edgesWithSelection(flow.edges, next),
              },
              ui: withSelection(ui, next),
            });
          },
          selectAll: () => {
            const { flow } = get();
            get().select({
              deviceIds: flow.nodes.filter((n) => n.type === "device").map((n) => n.id),
              groupIds: flow.nodes.filter((n) => n.type === "group").map((n) => n.id),
              linkIds: flow.edges.filter((e) => e.type === "cable").map((e) => e.id),
              logicalLinkIds: [
                ...new Set(
                  flow.edges.flatMap((e) => {
                    const entity = edgeEntity(e);
                    return entity.kind === "logical" ? [entity.id] : [];
                  }),
                ),
              ],
            });
          },
          clearSelection: () => {
            get().select(EMPTY_SELECTION);
          },
          focusEntities: (entities) => {
            set((s) => ({
              ui: {
                ...s.ui,
                focusRequest: {
                  deviceIds: entities.deviceIds ?? [],
                  linkIds: entities.linkIds ?? [],
                  logicalLinkIds: entities.logicalLinkIds ?? [],
                  groupIds: entities.groupIds ?? [],
                  nonce: (s.ui.focusRequest?.nonce ?? 0) + 1,
                },
              },
            }));
          },
          selectProblem: (problem) => {
            const doc = get().doc;
            const selection = selectionForProblem(doc, problem);
            if (isEmptySelection(selection)) {
              // A problem about a network alone (e.g. an address outside its CIDR): show it there.
              const networkId = networkIdForProblem(doc, problem);
              if (networkId) get().openNetworks(networkId);
              return;
            }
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
          setConnectionMode: (mode) => {
            set((s) =>
              s.ui.connectionMode === mode ? s : { ui: { ...s.ui, connectionMode: mode } },
            );
          },
          requestLogical: (pendingLogical) => {
            set((s) => ({ ui: { ...s.ui, pendingLogical } }));
          },
          cancelLogical: () => {
            set((s) => ({ ui: { ...s.ui, pendingLogical: null } }));
          },
          setMainView: (mainView) => {
            set((s) => (s.ui.mainView === mainView ? s : { ui: { ...s.ui, mainView } }));
          },
          setTablesTab: (tablesTab) => {
            set((s) => (s.ui.tablesTab === tablesTab ? s : { ui: { ...s.ui, tablesTab } }));
          },
          openNetworks: (networkId) => {
            set((s) => ({
              ui: {
                ...s.ui,
                networksDialog: {
                  open: true,
                  networkId: networkId === undefined ? s.ui.networksDialog.networkId : networkId,
                },
              },
            }));
          },
          closeNetworks: () => {
            set((s) =>
              s.ui.networksDialog.open
                ? { ui: { ...s.ui, networksDialog: { ...s.ui.networksDialog, open: false } } }
                : s,
            );
          },
          setNetworksDialog: (dialog) => {
            set((s) => ({
              ui: { ...s.ui, networksDialog: { ...s.ui.networksDialog, ...dialog } },
            }));
          },
          setVlanColors: (vlanColors) => {
            set((s) => (s.ui.vlanColors === vlanColors ? s : { ui: { ...s.ui, vlanColors } }));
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
