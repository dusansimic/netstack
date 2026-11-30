import { readFileSync } from "node:fs";
import { getTemplate } from "@netstack/catalog";
import {
  createDocument,
  type DeviceType,
  type LogicalLink,
  type NetstackDocument,
  parseDocument,
  validateSemantics,
} from "@netstack/format";
import { EdgeChangeset } from "@xyflow/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addLogicalLink,
  linksBetween,
  removeEntities,
  setLayer,
  updateLogicalLink,
} from "./doc-ops";
import { createEditorStore, type EditorStore } from "./editor-store";
import {
  docToEdges,
  docToFlowEdges,
  docToLogicalEdges,
  docToNodes,
  edgeEntity,
  type FlowEdge,
  type LogicalFlowEdge,
  layerVisible,
  mergeEdges,
} from "./mapping";

const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;
const examples = new URL("../../../../packages/format/examples/", import.meta.url);
const homelab = (): NetstackDocument => {
  const r = parseDocument(readFileSync(new URL("homelab.netstack.json", examples), "utf8"));
  if (!r.doc) throw new Error("cannot parse homelab");
  return r.doc;
};

let store: EditorStore;
const s = () => store.getState();
const doc = () => s().doc;

/** Three devices; a and b joined by two cables. */
function setup() {
  const a = s().addDevice(tpl("switch"), { x: 0, y: 0 });
  const b = s().addDevice(tpl("switch"), { x: 400, y: 0 });
  const c = s().addDevice(tpl("router"), { x: 800, y: 0 });
  const port = (id: string, name: string) => {
    const p = doc()
      .devices.find((d) => d.id === id)
      ?.ports.find((x) => x.name === name);
    if (!p) throw new Error(`no port ${name}`);
    return { deviceId: id, portId: p.id };
  };
  const l1 = s().connectPorts(port(a, "1"), port(b, "1"));
  const l2 = s().connectPorts(port(a, "2"), port(b, "2"));
  if (!l1.ok || !l2.ok) throw new Error("connect failed");
  return { a, b, c, l1: l1.linkId, l2: l2.linkId };
}
const ends = (...ids: string[]) => ids.map((deviceId) => ({ deviceId }));
const endsN = (...ids: string[]) => ends(...ids) as LogicalLink["endpoints"];

beforeEach(() => {
  store = createEditorStore(createDocument("Test"));
});

describe("logical link doc-ops", () => {
  it("addLogicalLink adds a link, omitting empty optional fields", () => {
    const d = createDocument("t");
    d.devices.push({ id: "a", name: "a", category: "switch", ports: [], portGroups: [] } as never);
    d.devices.push({ id: "b", name: "b", category: "switch", ports: [], portGroups: [] } as never);
    expect(
      addLogicalLink(d, { kind: "ha", endpoints: ends("a", "b"), memberLinkIds: [] }, "x"),
    ).toBe(true);
    expect(d.logicalLinks).toEqual([{ id: "x", kind: "ha", endpoints: ends("a", "b") }]);
  });
  it("addLogicalLink rejects fewer than two endpoints and unknown devices", () => {
    const d = createDocument("t");
    d.devices.push({ id: "a", name: "a", category: "switch", ports: [], portGroups: [] } as never);
    expect(addLogicalLink(d, { kind: "ha", endpoints: ends("a") }, "x")).toBe(false);
    expect(addLogicalLink(d, { kind: "ha", endpoints: ends("a", "zz") }, "x")).toBe(false);
    expect(d.logicalLinks).toEqual([]);
  });
  it("updateLogicalLink patches; undefined deletes the key", () => {
    const { a, b } = setup();
    const id = s().addLogicalLink({ kind: "vpn", endpoints: ends(a, b), label: "L" });
    if (!id) throw new Error("no id");
    s().updateLogicalLink(id, { kind: "tunnel", label: undefined });
    expect(doc().logicalLinks[0]).toEqual({ id, kind: "tunnel", endpoints: ends(a, b) });
    const d = createDocument("t");
    expect(updateLogicalLink(d, "nope", { kind: "ha" })).toBe(false);
  });
  it("linksBetween finds cables between exactly two devices, either orientation", () => {
    const { a, b, c, l1, l2 } = setup();
    expect(linksBetween(doc(), a, b).map((l) => l.id)).toEqual([l1, l2]);
    expect(linksBetween(doc(), b, a).map((l) => l.id)).toEqual([l1, l2]);
    expect(linksBetween(doc(), a, c)).toEqual([]);
  });
  it("removeEntities removes logical links and their view edge overrides", () => {
    const { a, b } = setup();
    const id = s().addLogicalLink({ kind: "vpn", endpoints: ends(a, b) }) as string;
    const d = structuredClone(doc());
    d.views[0].edges = [{ ref: id, color: "#fff" }];
    removeEntities(d, { logicalLinkIds: [id] });
    expect(d.logicalLinks).toEqual([]);
    expect(d.views[0].edges).toBeUndefined();
  });
  it("cascades: removing a device drops logical links left with < 2 endpoints", () => {
    const { a, b } = setup();
    s().addLogicalLink({ kind: "vpn", endpoints: ends(a, b) });
    s().removeDevices([a]);
    expect(doc().logicalLinks).toEqual([]);
  });
  it("cascades: removing a member cable prunes memberLinkIds", () => {
    const { a, b, l1, l2 } = setup();
    s().addLogicalLink({ kind: "lag", endpoints: ends(a, b), memberLinkIds: [l1, l2] });
    s().removeLinks([l1]);
    expect(doc().logicalLinks[0]?.memberLinkIds).toEqual([l2]);
    s().removeLinks([l2]);
    expect(doc().logicalLinks[0]).not.toHaveProperty("memberLinkIds");
  });
  it("setLayer hides with false and shows by removing the key", () => {
    const d = createDocument("t");
    setLayer(d, "logical", false);
    expect(d.views[0].layers).toEqual({ logical: false });
    setLayer(d, "hosting", false);
    setLayer(d, "logical", true);
    expect(d.views[0].layers).toEqual({ hosting: false });
    setLayer(d, "hosting", true);
    expect(d.views[0].layers).toBeUndefined();
  });
});

describe("logical edges mapping", () => {
  it("draws the homelab logical links with the style of their kind", () => {
    const edges = docToLogicalEdges(homelab());
    const vpn = edges.find((e) => e.id === "vpn-wg");
    expect(vpn).toMatchObject({
      type: "logical",
      source: "gw",
      target: "vps",
      sourceHandle: "__logical",
      targetHandle: "__logical",
      data: { logicalLinkId: "vpn-wg", kind: "vpn", color: "#f472b6", routing: "bezier" },
    });
    expect(vpn?.data?.label).toBe("WireGuard to VPS");
    expect(edges.find((e) => e.id === "lag-nas")?.data?.color).toBe("#a78bfa");
  });
  it("labels unlabeled links with kind and protocol", () => {
    const d = homelab();
    const link = d.logicalLinks[0];
    if (!link) throw new Error("no link");
    delete link.label;
    expect(docToLogicalEdges(d)[0]?.data?.label).toBe("vpn · wireguard");
    delete link.properties;
    expect(docToLogicalEdges(d)[0]?.data?.label).toBe("vpn");
  });
  it("draws more than two endpoints as a star from the first one", () => {
    const d = homelab();
    d.logicalLinks.push({
      id: "star",
      kind: "ha",
      endpoints: endsN("gw", "core-sw", "nas", "vps"),
    });
    const star = docToLogicalEdges(d).filter((e) => e.data?.logicalLinkId === "star");
    expect(star.map((e) => [e.id, e.source, e.target])).toEqual([
      ["star#1", "gw", "core-sw"],
      ["star#2", "gw", "nas"],
      ["star#3", "gw", "vps"],
    ]);
    expect(star.map((e) => edgeEntity(e))).toEqual(
      star.map(() => ({ kind: "logical", id: "star" })),
    );
  });
  it("respects view edge overrides", () => {
    const d = homelab();
    d.views[0].edges = [{ ref: "vpn-wg", color: "#123456", routing: "straight" }];
    const vpn = docToLogicalEdges(d).find((e) => e.id === "vpn-wg");
    expect(vpn?.data).toMatchObject({ color: "#123456", routing: "straight" });
  });
  it("docToFlowEdges is cables followed by logical links; docToEdges stays cables only", () => {
    const d = homelab();
    const all = docToFlowEdges(d);
    expect(docToEdges(d).every((e) => e.type === "cable")).toBe(true);
    expect(all.length).toBe(docToEdges(d).length + d.logicalLinks.length);
    expect(all.at(-1)?.type).toBe("logical");
  });
  it("skips links whose first endpoint has no node", () => {
    const d = homelab();
    d.views[0].nodes = d.views[0].nodes.filter((n) => n.ref !== "gw");
    expect(docToLogicalEdges(d).find((e) => e.id === "vpn-wg")).toBeUndefined();
  });
});

describe("layers mapping", () => {
  it("defaults to everything visible", () => {
    const d = homelab();
    expect(layerVisible(createDocument("x").views[0], "logical")).toBe(true);
    expect(docToFlowEdges(d).some((e) => e.hidden)).toBe(false);
    expect(docToNodes(d).some((n) => n.hidden)).toBe(false);
  });
  it("physical off hides cables only", () => {
    const d = homelab();
    setLayer(d, "physical", false);
    const edges = docToFlowEdges(d);
    expect(edges.filter((e) => e.type === "cable").every((e) => e.hidden)).toBe(true);
    expect(edges.filter((e) => e.type === "logical").some((e) => e.hidden)).toBe(false);
  });
  it("logical off hides logical edges only", () => {
    const d = homelab();
    setLayer(d, "logical", false);
    const edges = docToFlowEdges(d);
    expect(edges.filter((e) => e.type === "logical").every((e) => e.hidden)).toBe(true);
    expect(edges.filter((e) => e.type === "cable").some((e) => e.hidden)).toBe(false);
  });
  it("hosting off hides hosted guests and the edges that touch them", () => {
    const d = homelab();
    d.logicalLinks.push({ id: "g", kind: "ha", endpoints: endsN("vm-ha", "nas") });
    setLayer(d, "hosting", false);
    const hidden = docToNodes(d)
      .filter((n) => n.hidden)
      .map((n) => n.id)
      .sort();
    expect(hidden).toEqual(["ct-grafana", "ct-traefik", "vm-dns", "vm-gitea", "vm-ha"]);
    expect(docToLogicalEdges(d).find((e) => e.id === "g")?.hidden).toBe(true);
    expect(docToLogicalEdges(d).find((e) => e.id === "vpn-wg")?.hidden).toBeUndefined();
  });
  it("mergeEdges notices hidden, kind and label changes and keeps unchanged ones", () => {
    const d = homelab();
    const first = docToFlowEdges(d);
    expect(mergeEdges(first, docToFlowEdges(d))).toEqual(first);
    const same = docToFlowEdges(d);
    const merged = mergeEdges(first, same);
    for (const [i, e] of merged.entries()) expect(e).toBe(first[i]);
    setLayer(d, "logical", false);
    const hidden = mergeEdges(first, docToFlowEdges(d));
    const vpn = hidden.find((e) => e.id === "vpn-wg") as LogicalFlowEdge;
    expect(vpn.hidden).toBe(true);
    d.logicalLinks[0] = { ...(d.logicalLinks[0] as LogicalLink), label: "renamed" };
    const renamed = mergeEdges(hidden, docToFlowEdges(d)).find((e) => e.id === "vpn-wg");
    expect((renamed as LogicalFlowEdge).data?.label).toBe("renamed");
  });
});

describe("store: logical links", () => {
  it("addLogicalLink is one history entry; undo and redo", () => {
    const { a, b } = setup();
    const before = s().doc.logicalLinks;
    const id = s().addLogicalLink({ kind: "vpn", endpoints: ends(a, b) }) as string;
    expect(s().flow.edges.some((e) => e.id === id && e.type === "logical")).toBe(true);
    s().undo();
    expect(doc().logicalLinks).toBe(before);
    expect(s().flow.edges.some((e) => e.id === id)).toBe(false);
    s().redo();
    expect(doc().logicalLinks.map((l) => l.id)).toEqual([id]);
  });
  it("addLogicalLink returns null for an invalid spec without history", () => {
    const { a } = setup();
    const past = store.temporal.getState().pastStates.length;
    expect(s().addLogicalLink({ kind: "vpn", endpoints: ends(a) })).toBeNull();
    expect(store.temporal.getState().pastStates.length).toBe(past);
  });
  it("selection holds logical links; selectAll includes them; delete removes them", () => {
    const { a, b, l1 } = setup();
    const id = s().addLogicalLink({ kind: "vpn", endpoints: ends(a, b) }) as string;
    s().select({ deviceIds: [], linkIds: [], logicalLinkIds: [id] });
    expect(s().ui.selection).toEqual({
      deviceIds: [],
      linkIds: [],
      logicalLinkIds: [id],
      groupIds: [],
    });
    expect(s().flow.edges.find((e) => e.id === id)?.selected).toBe(true);
    s().selectAll();
    expect(s().ui.selection.logicalLinkIds).toEqual([id]);
    expect(s().ui.selection.linkIds).toContain(l1);
    s().clearSelection();
    s().select({ logicalLinkIds: [id] });
    s().deleteSelection();
    expect(doc().logicalLinks).toEqual([]);
    expect(doc().links.length).toBe(2);
  });
  it("selecting an edge through React Flow selects the logical link (star: every edge)", () => {
    const { a, b, c } = setup();
    const id = s().addLogicalLink({ kind: "ha", endpoints: ends(a, b, c) }) as string;
    expect(
      s()
        .flow.edges.filter((e) => e.type === "logical")
        .map((e) => e.id),
    ).toEqual([`${id}#1`, `${id}#2`]);
    s().applyEdgeChanges(
      new EdgeChangeset<FlowEdge>([{ id: `${id}#2`, type: "select", selected: true }]),
    );
    expect(s().ui.selection.logicalLinkIds).toEqual([id]);
    expect(s().flow.edges.filter((e) => e.selected).length).toBe(2);
  });
  it("a problem on a logical link selects it and asks to focus", () => {
    const { a, b } = setup();
    const id = s().addLogicalLink({ kind: "vpn", endpoints: ends(a, b) }) as string;
    s().selectProblem({ entityIds: [id] });
    expect(s().ui.selection.logicalLinkIds).toEqual([id]);
    expect(s().ui.focusRequest?.logicalLinkIds).toEqual([id]);
  });
  it("connection mode toggles and pending logical is set and cancelled", () => {
    expect(s().ui.connectionMode).toBe("physical");
    s().setConnectionMode("logical");
    expect(s().ui.connectionMode).toBe("logical");
    s().requestLogical({ a: "x", b: "y" });
    expect(s().ui.pendingLogical).toEqual({ a: "x", b: "y" });
    s().cancelLogical();
    expect(s().ui.pendingLogical).toBeNull();
  });
  it("created documents have no semantic errors with a logical link", () => {
    const { a, b, l1 } = setup();
    s().addLogicalLink({ kind: "lag", endpoints: ends(a, b), memberLinkIds: [l1] });
    expect(validateSemantics(doc()).filter((p) => p.severity === "error")).toEqual([]);
  });
});

describe("store: layers", () => {
  it("setLayer is undoable and marks the document changed", () => {
    store = createEditorStore(homelab());
    const before = doc();
    s().setLayer("logical", false);
    expect(doc().views[0]?.layers?.logical).toBe(false);
    expect(doc().document.updatedAt).not.toBe(before.document.updatedAt);
    expect(s().flow.edges.find((e) => e.id === "vpn-wg")?.hidden).toBe(true);
    s().undo();
    expect(doc().views[0]?.layers?.logical).toBe(true);
    expect(s().flow.edges.find((e) => e.id === "vpn-wg")?.hidden).toBeFalsy();
    s().redo();
    expect(s().flow.edges.find((e) => e.id === "vpn-wg")?.hidden).toBe(true);
  });
  it("hidden entities leave the selection and are not selected by selectAll", () => {
    store = createEditorStore(homelab());
    s().select({ logicalLinkIds: ["vpn-wg"], deviceIds: ["vm-ha"] });
    expect(s().ui.selection.logicalLinkIds).toEqual(["vpn-wg"]);
    s().setLayer("logical", false);
    s().setLayer("hosting", false);
    expect(s().ui.selection).toEqual({
      deviceIds: [],
      linkIds: [],
      logicalLinkIds: [],
      groupIds: [],
    });
    s().selectAll();
    expect(s().ui.selection.logicalLinkIds).toEqual([]);
    expect(s().ui.selection.deviceIds).not.toContain("vm-ha");
    expect(s().ui.selection.deviceIds).toContain("gw");
    s().setLayer("physical", false);
    s().selectAll();
    expect(s().ui.selection.linkIds).toEqual([]);
    s().select({ logicalLinkIds: ["vpn-wg"] });
    expect(s().ui.selection.logicalLinkIds).toEqual([]);
  });
});
