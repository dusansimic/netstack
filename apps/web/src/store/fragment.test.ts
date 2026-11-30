import { readFileSync } from "node:fs";
import { getTemplate } from "@netstack/catalog";
import {
  createDocument,
  type DeviceType,
  type NetstackDocument,
  newId,
  parseDocument,
  validateSchema,
  validateSemantics,
} from "@netstack/format";
import { beforeEach, describe, expect, it } from "vitest";
import { createEditorStore, type EditorStore } from "./editor-store";
import {
  extractFragment,
  type Fragment,
  parseFragment,
  pasteFragment,
  serializeFragment,
} from "./fragment";

const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;
const examples = new URL("../../../../packages/format/examples/", import.meta.url);
const example = (name: string): NetstackDocument => {
  const r = parseDocument(readFileSync(new URL(`${name}.netstack.json`, examples), "utf8"));
  if (!r.doc) throw new Error(`cannot parse ${name}`);
  return r.doc;
};

let store: EditorStore;
const s = () => store.getState();
const doc = () => s().doc;
const device = (id: string) => doc().devices.find((d) => d.id === id);
const node = (ref: string) => doc().views[0].nodes.find((n) => n.ref === ref);
const past = () => store.temporal.getState().pastStates.length;
const port = (deviceId: string, name: string) => {
  const p = device(deviceId)?.ports.find((x) => x.name === name);
  if (!p) throw new Error(`no port ${name}`);
  return { deviceId, portId: p.id };
};
const box = (w = 640, h = 440) => ({ width: w, height: h });
const sel = (deviceIds: string[] = [], groupIds: string[] = []) => ({ deviceIds, groupIds });
const semErrors = (d: NetstackDocument) =>
  validateSemantics(d)
    .filter((p) => p.severity === "error")
    .map((p) => p.code);
const allIds = (d: NetstackDocument): string[] => [
  ...d.devices.flatMap((x) => [x.id, ...x.ports.map((p) => `${x.id}/${p.id}`)]),
  ...d.links.map((x) => x.id),
  ...d.logicalLinks.map((x) => x.id),
  ...d.groups.map((x) => x.id),
];

beforeEach(() => {
  store = createEditorStore(createDocument("T"));
});

/** Two switches joined by a cable plus a router that stays outside the selection. */
function twoSwitches() {
  const a = s().addDevice(tpl("switch"), { x: 16, y: 24 });
  const b = s().addDevice(tpl("switch"), { x: 416, y: 24 });
  const r = s().addDevice(tpl("router"), { x: 16, y: 400 });
  s().connectPorts(port(a, "1"), port(b, "1"));
  s().connectPorts(port(a, "2"), port(r, "LAN1"));
  return { a, b, r };
}

describe("extractFragment", () => {
  it("keeps only cables with both ends selected", () => {
    const { a, b } = twoSwitches();
    const f = extractFragment(doc(), sel([a, b]));
    expect(f.devices.map((d) => d.id)).toEqual([a, b]);
    expect(f.links).toHaveLength(1);
    expect(f.kind).toBe("netstack-fragment");
    expect(f.sourceDocumentId).toBe(doc().document.id);
  });

  it("a host brings its guests; a group its whole subtree", () => {
    const host = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 120 }, { hostId: host, parentRef: host });
    const room = s().addGroup("room", { x: 600, y: 0 }, box(480, 320));
    const rack = s().addGroup("rack", { x: 10, y: 40 }, { ...box(280, 600), parentRef: room });
    s().updateGroup(rack, { parentId: room });
    const sw = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: rack, rackGroupId: rack },
    );
    expect(extractFragment(doc(), sel([host])).devices.map((d) => d.id)).toEqual([host, vm]);
    const f = extractFragment(doc(), sel([], [room]));
    expect(f.groups.map((g) => g.id)).toEqual([room, rack]);
    expect(f.devices.map((d) => d.id)).toEqual([sw]);
  });

  it("logical links need every endpoint; members are filtered", () => {
    const { a, b, r } = twoSwitches();
    const link = doc().links[0]?.id as string;
    s().addLogicalLink({
      kind: "lag",
      endpoints: [{ deviceId: a }, { deviceId: b }],
      memberLinkIds: [link],
    });
    s().addLogicalLink({ kind: "vpn", endpoints: [{ deviceId: a }, { deviceId: r }] });
    const f = extractFragment(doc(), sel([a, b]));
    expect(f.logicalLinks).toHaveLength(1);
    expect(f.logicalLinks[0]?.memberLinkIds).toEqual([link]);
  });

  it("nested nodes whose parent is not copied get absolute positions", () => {
    const room = s().addGroup("room", { x: 100, y: 200 }, box(480, 320));
    const sw = s().addDevice(tpl("switch"), { x: 10, y: 40 }, { parentRef: room, groupId: room });
    const f = extractFragment(doc(), sel([sw]));
    expect(f.viewNodes[0]).toMatchObject({ x: 110, y: 240 });
    expect(f.viewNodes[0]).not.toHaveProperty("parentRef");
    expect(f.origins[sw]).toEqual({ parentRef: room, x: 10, y: 40 });
  });
});

describe("pasteFragment remaps ids", () => {
  it("fresh unique ids everywhere, links and ports rewired, valid document", () => {
    const { a, b } = twoSwitches();
    const f = extractFragment(doc(), sel([a, b]));
    const before = new Set(allIds(doc()));
    // pasteFragment mutates: run on a plain copy instead of the frozen store doc.
    const copy = structuredClone(doc());
    const r = pasteFragment(copy, f, { newId, offset: 40 });
    expect(copy.devices).toHaveLength(doc().devices.length + 2);
    expect(r.linkIds).toHaveLength(1);
    const ids = allIds(copy);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of r.deviceIds) expect(before.has(id)).toBe(false);
    const link = copy.links.find((l) => l.id === r.linkIds[0]);
    const newDevices = new Set(r.deviceIds);
    expect(newDevices.has(link?.a.deviceId ?? "")).toBe(true);
    expect(newDevices.has(link?.b.deviceId ?? "")).toBe(true);
    const owner = copy.devices.find((d) => d.id === link?.a.deviceId);
    expect(owner?.ports.some((p) => p.id === link?.a.portId)).toBe(true);
    expect(validateSchema(copy).ok).toBe(true);
    expect(semErrors(copy)).toEqual([]);
  });

  it("remaps parentPortId, port group port ids, host, group, rack, group parent, view parents", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box(900, 900));
    const rack = s().addGroup("rack", { x: 10, y: 40 }, { ...box(280, 600), parentRef: room });
    s().updateGroup(rack, { parentId: room });
    const sw = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: rack, rackGroupId: rack },
    );
    const host = s().addDevice(
      tpl("hypervisor"),
      { x: 400, y: 40 },
      { parentRef: room, groupId: room },
    );
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 120 }, { hostId: host, parentRef: host });
    s().updateDevice(sw, {
      ports: device(sw)?.ports.map((p, i) =>
        i === 1 ? { ...p, parentPortId: device(sw)?.ports[0]?.id as string } : p,
      ) as never,
    });
    const f = extractFragment(doc(), sel([], [room]));
    const copy = structuredClone(doc());
    const r = pasteFragment(copy, f, { newId, offset: 40 });
    expect(r.groupIds).toHaveLength(2);
    expect(r.deviceIds).toHaveLength(3);
    const [newRoom, newRack] = r.groupIds as [string, string];
    const map = r.deviceIdMap;
    const nSw = copy.devices.find((d) => d.id === map.get(sw)) as NonNullable<
      ReturnType<typeof device>
    >;
    const nHost = copy.devices.find((d) => d.id === map.get(host)) as NonNullable<
      ReturnType<typeof device>
    >;
    const nVm = copy.devices.find((d) => d.id === map.get(vm)) as NonNullable<
      ReturnType<typeof device>
    >;
    expect(copy.groups.find((g) => g.id === newRack)?.parentId).toBe(newRoom);
    expect(nSw.rack?.groupId).toBe(newRack);
    expect(nHost.groupId).toBe(newRoom);
    expect(nVm.hostId).toBe(nHost.id);
    const own = new Set(nSw.ports.map((p) => p.id));
    expect(nSw.ports[1]?.parentPortId).toBe(nSw.ports[0]?.id);
    for (const g of nSw.portGroups) for (const p of g.portIds) expect(own.has(p)).toBe(true);
    const nodes = new Map(copy.views[0].nodes.map((n) => [n.ref, n]));
    expect(nodes.get(newRack)?.parentRef).toBe(newRoom);
    expect(nodes.get(nSw.id)?.parentRef).toBe(newRack);
    expect(nodes.get(nHost.id)?.parentRef).toBe(newRoom);
    expect(nodes.get(nVm.id)?.parentRef).toBe(nHost.id);
    expect(nodes.get(newRoom)).toMatchObject({ x: 40, y: 40 });
    expect(nodes.get(newRoom)).not.toHaveProperty("parentRef");
    // Children keep their relative position.
    expect(nodes.get(nVm.id)).toMatchObject({ x: 20, y: 120 });
    expect(r.rootGroupIds).toEqual([newRoom]);
    expect(r.rootDeviceIds).toEqual([]);
    expect(semErrors(copy)).toEqual([]);
    expect(validateSchema(copy).ok).toBe(true);
  });

  it("drops references to entities outside the fragment (pointer paste)", () => {
    const room = s().addGroup("room", { x: 100, y: 100 }, box(480, 320));
    const host = s().addDevice(
      tpl("hypervisor"),
      { x: 10, y: 40 },
      { parentRef: room, groupId: room },
    );
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 120 }, { hostId: host, parentRef: host });
    const rack = s().addGroup("rack", { x: 700, y: 0 }, box(280, 600));
    const sw = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: rack, rackGroupId: rack },
    );
    const f = extractFragment(doc(), sel([vm, sw, host]));
    const copy = structuredClone(doc());
    const r = pasteFragment(copy, f, { newId, at: { x: 800, y: 800 } });
    const n = (id: string) => copy.devices.find((d) => d.id === r.deviceIdMap.get(id));
    expect(n(host)?.groupId).toBeUndefined();
    expect(n(sw)?.rack).toBeUndefined();
    expect(n(vm)?.hostId).toBe(n(host)?.id); // host is in the fragment
    const nodes = new Map(copy.views[0].nodes.map((x) => [x.ref, x]));
    expect(nodes.get(n(host)?.id ?? "")?.parentRef).toBeUndefined();
    expect(nodes.get(n(sw)?.id ?? "")?.parentRef).toBeUndefined();
    expect(semErrors(copy)).toEqual([]);
  });

  it("a guest whose host is not copied loses hostId but stays virtual", () => {
    const host = s().addDevice(tpl("hypervisor"), { x: 0, y: 0 });
    const vm = s().addDevice(tpl("vm"), { x: 20, y: 120 }, { hostId: host, parentRef: host });
    const f = extractFragment(doc(), sel([vm]));
    const copy = structuredClone(doc());
    const r = pasteFragment(copy, f, { newId, at: { x: 500, y: 500 } });
    const created = copy.devices.find((d) => d.id === r.deviceIds[0]);
    expect(created?.hostId).toBeUndefined();
    expect(created?.virtual).toBe(true);
    expect(semErrors(copy)).toEqual([]);
  });

  it("logical links: endpoints and members remapped, network kept", () => {
    const { a, b } = twoSwitches();
    const net = "net-1";
    s().loadDocument({
      ...doc(),
      networks: [{ id: net, name: "lan", vlanId: 20, ipv4Cidr: "10.0.0.0/24" }],
    });
    const link = doc().links[0]?.id as string;
    s().addLogicalLink({
      kind: "lag",
      endpoints: [{ deviceId: a, portId: port(a, "1").portId }, { deviceId: b }],
      memberLinkIds: [link],
      networkId: net,
    });
    const f = extractFragment(doc(), sel([a, b]));
    const copy = structuredClone(doc());
    const r = pasteFragment(copy, f, { newId, offset: 40 });
    const ll = copy.logicalLinks.find((l) => l.id === r.logicalLinkIds[0]);
    expect(ll?.networkId).toBe(net);
    expect(ll?.memberLinkIds).toEqual([r.linkIds[0]]);
    expect(ll?.endpoints.map((e) => e.deviceId)).toEqual([
      r.deviceIdMap.get(a),
      r.deviceIdMap.get(b),
    ]);
    const nA = copy.devices.find((d) => d.id === r.deviceIdMap.get(a));
    expect(nA?.ports.some((p) => p.id === ll?.endpoints[0]?.portId)).toBe(true);
    expect(semErrors(copy)).toEqual([]);
  });
});

describe("pasteFragment names and per-instance data", () => {
  it("unique -copy names; hostname, serial, asset tag, mgmt address are not copied", () => {
    const a = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    s().updateDevice(a, {
      hostname: "sw",
      serial: "S",
      assetTag: "T",
      mgmt: { ipv4: "10.0.0.2" },
      tags: ["core"],
    });
    const f = extractFragment(doc(), sel([a]));
    const copy = structuredClone(doc());
    const r1 = pasteFragment(copy, f, { newId, offset: 40 });
    const r2 = pasteFragment(copy, f, { newId, offset: 80 });
    const names = copy.devices.map((d) => d.name);
    expect(names).toEqual(["switch-1", "switch-1-copy", "switch-1-copy-2"]);
    const c = copy.devices.find((d) => d.id === r1.deviceIds[0]);
    expect(c).not.toHaveProperty("hostname");
    expect(c).not.toHaveProperty("serial");
    expect(c).not.toHaveProperty("assetTag");
    expect(c).not.toHaveProperty("mgmt");
    expect(c?.tags).toEqual(["core"]);
    expect(r2.deviceIds[0]).not.toBe(r1.deviceIds[0]);
  });

  it("keeps the name when it is free (cut and paste, other document)", () => {
    const a = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const f = extractFragment(doc(), sel([a]));
    const other = createDocument("Other");
    pasteFragment(other, f, { newId, at: { x: 0, y: 0 } });
    expect(other.devices[0]?.name).toBe("switch-1");
  });
});

describe("in-place paste into the same document keeps containers", () => {
  it("rack member gets the next free slot in the same rack (rack not copied)", () => {
    const rack = s().addGroup("rack", { x: 0, y: 0 }, box(280, 600));
    const sw = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: rack, rackGroupId: rack },
    );
    const f = extractFragment(doc(), sel([sw]));
    const copy = structuredClone(doc());
    const r1 = pasteFragment(copy, f, { newId, offset: 40 });
    const r2 = pasteFragment(copy, f, { newId, offset: 80 });
    const slot = (id: string) => copy.devices.find((d) => d.id === id)?.rack;
    expect(slot(r1.deviceIds[0] ?? "")).toMatchObject({ groupId: rack, uStart: 2 });
    expect(slot(r2.deviceIds[0] ?? "")).toMatchObject({ groupId: rack, uStart: 3 });
    expect(copy.views[0].nodes.find((n) => n.ref === r1.deviceIds[0])?.parentRef).toBe(rack);
    expect(semErrors(copy)).toEqual([]);
  });

  it("a container deleted since the copy is dropped", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box(480, 320));
    const sw = s().addDevice(tpl("switch"), { x: 10, y: 40 }, { parentRef: room, groupId: room });
    const f = extractFragment(doc(), sel([sw]));
    const copy = structuredClone(doc());
    copy.groups = [];
    copy.devices[0] && delete copy.devices[0].groupId;
    copy.views[0].nodes = copy.views[0].nodes.filter((n) => n.ref !== room);
    const r = pasteFragment(copy, f, { newId, offset: 40 });
    const created = copy.devices.find((d) => d.id === r.deviceIds[0]);
    expect(created?.groupId).toBeUndefined();
    expect(copy.views[0].nodes.find((n) => n.ref === created?.id)).not.toHaveProperty("parentRef");
  });
});

describe("networks", () => {
  const withNetworks = () => {
    const d = createDocument("Src");
    d.networks = [
      {
        id: "n-lan",
        name: "lan",
        vlanId: 20,
        ipv4Cidr: "10.0.0.0/24",
        gatewayDeviceId: "whatever",
        addresses: [{ id: "ip1", address: "10.0.0.5" }],
        ranges: [],
      } as never,
      { id: "n-mgmt", name: "mgmt", vlanId: 10 },
    ];
    store = createEditorStore(d);
    const sw = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const p = device(sw)?.ports ?? [];
    s().updateDevice(sw, {
      ports: [
        {
          ...(p[0] as (typeof p)[number]),
          vlan: { untaggedNetworkId: "n-lan", taggedNetworkIds: ["n-mgmt"] },
        },
        ...p.slice(1),
      ],
      mgmt: { ipv4: "10.0.0.2", networkId: "n-mgmt" },
    });
    return sw;
  };

  it("another document gets the referenced networks without IPAM data and gateway", () => {
    const sw = withNetworks();
    const f = extractFragment(doc(), sel([sw]));
    expect(f.networks.map((n) => n.id).sort()).toEqual(["n-lan", "n-mgmt"]);
    for (const n of f.networks) {
      expect(n).not.toHaveProperty("addresses");
      expect(n).not.toHaveProperty("ranges");
      expect(n).not.toHaveProperty("gatewayDeviceId");
    }
    const target = createDocument("Target");
    target.networks = [{ id: "n-mgmt", name: "management" }];
    pasteFragment(target, f, { newId, at: { x: 0, y: 0 } });
    expect(target.networks.map((n) => n.id)).toEqual(["n-mgmt", "n-lan"]);
    expect(target.networks[0]?.name).toBe("management");
    const d = target.devices[0];
    expect(d?.ports[0]?.vlan).toEqual({ untaggedNetworkId: "n-lan", taggedNetworkIds: ["n-mgmt"] });
    expect(d?.mgmt).toEqual({ networkId: "n-mgmt" });
    expect(semErrors(target)).toEqual([]);
  });

  it("the same document keeps refs to existing networks and drops deleted ones", () => {
    const sw = withNetworks();
    const f = extractFragment(doc(), sel([sw]));
    const copy = structuredClone(doc());
    copy.networks = copy.networks.filter((n) => n.id !== "n-lan");
    const r = pasteFragment(copy, f, { newId, offset: 40 });
    const created = copy.devices.find((d) => d.id === r.deviceIds[0]);
    expect(created?.ports[0]?.vlan).toEqual({ taggedNetworkIds: ["n-mgmt"] });
    expect(copy.networks).toHaveLength(1);
  });
});

describe("positions", () => {
  it("paste at a point puts the top-left of the bounding box there, snapped to the grid", () => {
    const { a, b } = twoSwitches();
    const f = extractFragment(doc(), sel([a, b]));
    const copy = structuredClone(doc());
    const r = pasteFragment(copy, f, { newId, at: { x: 203, y: 301 } });
    const nodes = copy.views[0].nodes;
    const na = nodes.find((n) => n.ref === r.deviceIdMap.get(a));
    const nb = nodes.find((n) => n.ref === r.deviceIdMap.get(b));
    expect(na).toMatchObject({ x: 200, y: 304 });
    expect((nb?.x ?? 0) - (na?.x ?? 0)).toBe(400);
  });

  it("offset moves root nodes", () => {
    const { a } = twoSwitches();
    const f = extractFragment(doc(), sel([a]));
    const copy = structuredClone(doc());
    const r = pasteFragment(copy, f, { newId, offset: 0 });
    expect(copy.views[0].nodes.find((n) => n.ref === r.deviceIds[0])).toMatchObject({
      x: 16,
      y: 24,
    });
  });
});

describe("store actions", () => {
  it("duplicateSelection copies cables and groups with their contents as one entry", () => {
    const { a, b } = twoSwitches();
    const room = s().addGroup("room", { x: 800, y: 0 }, box(480, 320));
    const inRoom = s().addDevice(
      tpl("switch"),
      { x: 10, y: 40 },
      { parentRef: room, groupId: room },
    );
    s().updateDevice(inRoom, { name: "in-room" });
    s().select({ deviceIds: [a, b], groupIds: [room], linkIds: [], logicalLinkIds: [] });
    const n = past();
    s().duplicateSelection();
    expect(past()).toBe(n + 1);
    expect(doc().devices).toHaveLength(7);
    expect(doc().links).toHaveLength(3);
    expect(doc().groups).toHaveLength(2);
    expect(s().ui.selection.groupIds).toHaveLength(1);
    expect(s().ui.selection.deviceIds).toHaveLength(2);
    expect(s().ui.selection.deviceIds).not.toContain(a);
    expect(semErrors(doc())).toEqual([]);
    s().undo();
    expect(doc().devices).toHaveLength(4);
    expect(doc().groups).toHaveLength(1);
  });

  it("cut removes the selection in one entry; paste restores it in place", () => {
    const { a, b } = twoSwitches();
    s().select({ deviceIds: [a, b], linkIds: [], logicalLinkIds: [], groupIds: [] });
    const n = past();
    const f = s().cutSelection() as Fragment;
    expect(past()).toBe(n + 1);
    expect(doc().devices).toHaveLength(1);
    expect(doc().links).toHaveLength(0);
    const r = s().paste(f, undefined, 0);
    expect(past()).toBe(n + 2);
    expect(doc().devices).toHaveLength(3);
    expect(doc().links).toHaveLength(1);
    expect(r?.rootDeviceIds).toHaveLength(2);
    expect(
      doc()
        .devices.map((d) => d.name)
        .sort(),
    ).toEqual(["router-1", "switch-1", "switch-2"]);
    expect(node(r?.rootDeviceIds[0] ?? "")).toMatchObject({ x: 16, y: 24 });
    s().undo();
    expect(doc().devices).toHaveLength(1);
    s().undo();
    expect(doc().devices).toHaveLength(3);
  });

  it("cutting a group removes its contents; copy of an empty selection does nothing", () => {
    const room = s().addGroup("room", { x: 0, y: 0 }, box(480, 320));
    s().addDevice(tpl("switch"), { x: 10, y: 40 }, { parentRef: room, groupId: room });
    expect(s().copySelection()).toBeNull();
    s().select({ groupIds: [room], deviceIds: [], linkIds: [], logicalLinkIds: [] });
    expect(s().cutSelection()).not.toBeNull();
    expect(doc().devices).toHaveLength(0);
    expect(doc().groups).toHaveLength(0);
  });

  it("paste into another document", () => {
    const { a, b } = twoSwitches();
    const f = extractFragment(doc(), sel([a, b]));
    store = createEditorStore(createDocument("Other"));
    const r = s().paste(f, { x: 64, y: 64 });
    expect(r?.deviceIds).toHaveLength(2);
    expect(doc().links).toHaveLength(1);
    expect(validateSchema(doc()).ok).toBe(true);
    expect(semErrors(doc())).toEqual([]);
  });

  it("works on the homelab example: whole document copy pastes cleanly", () => {
    const home = example("homelab");
    store = createEditorStore(home);
    const f = extractFragment(home, {
      deviceIds: home.devices.map((d) => d.id),
      groupIds: home.groups.map((g) => g.id),
    });
    expect(f.links).toHaveLength(home.links.length);
    const before = semErrors(home);
    const r = s().paste(f, undefined, 40);
    expect(r).not.toBeNull();
    expect(doc().devices).toHaveLength(home.devices.length * 2);
    expect(doc().links).toHaveLength(home.links.length * 2);
    const ids = allIds(doc());
    expect(new Set(ids).size).toBe(ids.length);
    expect(semErrors(doc())).toEqual(before);
    expect(validateSchema(doc()).ok).toBe(true);
  });
});

describe("parseFragment", () => {
  const make = () => {
    const { a, b } = twoSwitches();
    return extractFragment(doc(), sel([a, b]));
  };

  it("round-trips a serialized fragment", () => {
    const f = make();
    expect(parseFragment(serializeFragment(f))).toEqual(f);
  });

  it("rejects ordinary text, other JSON and broken data", () => {
    const f = make();
    expect(parseFragment("hello world, this is text")).toBeNull();
    expect(parseFragment(JSON.stringify({ kind: "something-else", devices: [] }))).toBeNull();
    expect(parseFragment('{"kind":"netstack-fragment", broken')).toBeNull();
    expect(parseFragment(JSON.stringify({ ...f, formatVersion: "2.0.0" }))).toBeNull();
    expect(parseFragment(JSON.stringify({ ...f, devices: "nope" }))).toBeNull();
    expect(parseFragment(JSON.stringify({ ...f, devices: [], groups: [] }))).toBeNull();
    expect(parseFragment(JSON.stringify({ ...f, origins: { x: { parentRef: 1 } } }))).toBeNull();
  });

  it("rejects fragments with schema-invalid parts", () => {
    const f = make();
    const badDevice = { ...f, devices: [{ ...f.devices[0], category: 12 }, ...f.devices.slice(1)] };
    expect(parseFragment(JSON.stringify(badDevice))).toBeNull();
    const badId = { ...f, devices: [{ ...f.devices[0], id: "has space/slash" }] };
    expect(parseFragment(JSON.stringify(badId))).toBeNull();
    const extra = { ...f, devices: [{ ...f.devices[0], evil: true }] };
    expect(parseFragment(JSON.stringify(extra))).toBeNull();
  });

  it("rejects fragments with repeated ids", () => {
    const f = make();
    const [first, second] = f.devices;
    if (!first || !second) throw new Error("fixture needs two devices");
    const sameDevice = { ...f, devices: [first, { ...second, id: first.id }] };
    expect(parseFragment(JSON.stringify(sameDevice))).toBeNull();
    const [p0, p1] = first.ports;
    if (!p0 || !p1) throw new Error("fixture needs two ports");
    const samePort = {
      ...f,
      devices: [{ ...first, ports: [p0, { ...p1, id: p0.id }] }, second],
    };
    expect(parseFragment(JSON.stringify(samePort))).toBeNull();
  });

  it("tolerates a dangling cable (dropped when pasted)", () => {
    const f = make();
    const dangling = { ...f, devices: f.devices.slice(0, 1) };
    const parsed = parseFragment(JSON.stringify(dangling));
    expect(parsed).not.toBeNull();
    const copy = createDocument("X");
    pasteFragment(copy, parsed as Fragment, { newId, at: { x: 0, y: 0 } });
    expect(copy.links).toHaveLength(0);
    expect(validateSchema(copy).ok).toBe(true);
  });
});
