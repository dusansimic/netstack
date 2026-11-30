import { getTemplate } from "@netstack/catalog";
import {
  createDocument,
  type DeviceType,
  nextFreeAddress,
  type Problem,
  validateSchema,
  validateSemantics,
} from "@netstack/format";
import { beforeEach, describe, expect, it } from "vitest";
import { createEditorStore, type EditorStore } from "./editor-store";
import { extractFragment, pasteFragment } from "./fragment";
import { networkReferences, nextFreeVlanId } from "./network-ops";
import { networkIdForProblem } from "./problems";

const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;

let store: EditorStore;
const s = () => store.getState();
const doc = () => s().doc;
const past = () => store.temporal.getState().pastStates.length;
const net = (id: string) => doc().networks.find((n) => n.id === id);
const device = (id: string) => doc().devices.find((d) => d.id === id);

beforeEach(() => {
  store = createEditorStore(createDocument("T"));
});

describe("networks", () => {
  it("addNetwork gives unique default names and is one history entry", () => {
    const a = s().addNetwork();
    const b = s().addNetwork();
    expect(net(a)?.name).toBe("network-1");
    expect(net(b)?.name).toBe("network-2");
    expect(past()).toBe(2);
  });

  it("addNetwork keeps given fields", () => {
    const id = s().addNetwork({ name: "lan", vlanId: 20, ipv4Cidr: "10.0.20.0/24" });
    expect(net(id)).toMatchObject({ name: "lan", vlanId: 20, ipv4Cidr: "10.0.20.0/24" });
  });

  it("nextFreeVlanId skips used ids", () => {
    s().addNetwork({ vlanId: 1 });
    s().addNetwork({ vlanId: 2 });
    expect(nextFreeVlanId(doc())).toBe(3);
  });

  it("updateNetwork patches and deletes keys, never blanks the name", () => {
    const id = s().addNetwork({ name: "lan", vlanId: 20, description: "x" });
    s().updateNetwork(id, { vlanId: undefined, description: "", name: "" });
    expect(net(id)).toEqual({ id, name: "lan" });
  });

  it("no-op update creates no history entry", () => {
    const id = s().addNetwork({ name: "lan" });
    const before = past();
    s().updateNetwork(id, { name: "lan" });
    expect(past()).toBe(before);
  });
});

describe("setPortVlans", () => {
  it("sets untagged and tagged on several ports and clears them again", () => {
    const sw = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const lan = s().addNetwork({ name: "lan", vlanId: 20 });
    const iot = s().addNetwork({ name: "iot", vlanId: 30 });
    const ports = (device(sw)?.ports ?? []).slice(0, 3).map((p) => p.id);
    const before = past();
    s().setPortVlans(sw, ports, { untaggedNetworkId: lan, taggedNetworkIds: [iot] });
    expect(past()).toBe(before + 1);
    for (const id of ports) {
      expect(device(sw)?.ports.find((p) => p.id === id)?.vlan).toEqual({
        untaggedNetworkId: lan,
        taggedNetworkIds: [iot],
      });
    }
    expect(device(sw)?.ports[3]?.vlan).toBeUndefined();
    s().setPortVlans(sw, ports, { untaggedNetworkId: null, taggedNetworkIds: [] });
    expect(device(sw)?.ports.every((p) => p.vlan === undefined)).toBe(true);
  });

  it("untagged network leaves the tagged list of that port", () => {
    const sw = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const lan = s().addNetwork({ name: "lan" });
    const iot = s().addNetwork({ name: "iot" });
    const port = device(sw)?.ports[0]?.id as string;
    s().setPortVlans(sw, [port], { taggedNetworkIds: [lan, iot] });
    s().setPortVlans(sw, [port], { untaggedNetworkId: lan });
    expect(device(sw)?.ports[0]?.vlan).toEqual({ untaggedNetworkId: lan, taggedNetworkIds: [iot] });
  });

  it("ignores unknown networks and does not record unchanged writes", () => {
    const sw = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const port = device(sw)?.ports[0]?.id as string;
    const before = past();
    s().setPortVlans(sw, [port], { untaggedNetworkId: "nope", taggedNetworkIds: ["nope"] });
    expect(past()).toBe(before);
    expect(device(sw)?.ports[0]?.vlan).toBeUndefined();
  });
});

describe("removeNetworks cascade", () => {
  it("clears ports, management network and logical link in one undoable entry", () => {
    const a = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const b = s().addDevice(tpl("router"), { x: 400, y: 0 });
    const lan = s().addNetwork({ name: "lan", vlanId: 20 });
    const iot = s().addNetwork({ name: "iot", vlanId: 30 });
    const p0 = device(a)?.ports[0]?.id as string;
    const p1 = device(a)?.ports[1]?.id as string;
    s().setPortVlans(a, [p0], { untaggedNetworkId: lan, taggedNetworkIds: [iot] });
    s().setPortVlans(a, [p1], { untaggedNetworkId: lan });
    s().updateDevice(b, { mgmt: { ipv4: "10.0.20.2", networkId: lan } });
    const ll = s().addLogicalLink({
      kind: "vpn",
      endpoints: [{ deviceId: a }, { deviceId: b }],
      networkId: lan,
    }) as string;
    expect(networkReferences(doc(), lan)).toMatchObject({
      untaggedPorts: 2,
      taggedPorts: 0,
      mgmtDevices: 1,
      logicalLinks: 1,
    });

    const before = past();
    s().removeNetworks([lan]);
    expect(past()).toBe(before + 1);
    expect(net(lan)).toBeUndefined();
    expect(device(a)?.ports[0]?.vlan).toEqual({ taggedNetworkIds: [iot] });
    expect(device(a)?.ports[1]?.vlan).toBeUndefined();
    expect(device(b)?.mgmt).toEqual({ ipv4: "10.0.20.2" });
    expect(doc().logicalLinks.find((l) => l.id === ll)?.networkId).toBeUndefined();
    expect(validateSchema(doc()).ok).toBe(true);

    s().undo();
    expect(net(lan)).toBeDefined();
    expect(device(a)?.ports[1]?.vlan?.untaggedNetworkId).toBe(lan);
    expect(device(b)?.mgmt?.networkId).toBe(lan);
    expect(doc().logicalLinks.find((l) => l.id === ll)?.networkId).toBe(lan);
  });

  it("removing a tagged-only mgmt block drops the empty mgmt object", () => {
    const b = s().addDevice(tpl("router"), { x: 0, y: 0 });
    const lan = s().addNetwork({ name: "lan" });
    s().updateDevice(b, { mgmt: { networkId: lan } });
    s().removeNetworks([lan]);
    expect(device(b)?.mgmt).toBeUndefined();
  });
});

describe("IPAM addresses and ranges", () => {
  it("adds, edits and removes addresses; empty lists disappear", () => {
    const lan = s().addNetwork({ name: "lan", ipv4Cidr: "10.0.20.0/24" });
    const free = nextFreeAddress(net(lan) ?? {});
    expect(free).toBe("10.0.20.1");
    const a = s().addAddress(lan, { address: free as string, status: "active" }) as string;
    expect(net(lan)?.addresses).toHaveLength(1);
    expect(nextFreeAddress(net(lan) ?? {})).toBe("10.0.20.2");
    s().updateAddress(a, { dnsName: "gw.lan", status: undefined });
    expect(net(lan)?.addresses?.[0]).toEqual({ id: a, address: "10.0.20.1", dnsName: "gw.lan" });
    s().removeAddresses([a]);
    expect(net(lan)?.addresses).toBeUndefined();
    expect(s().addAddress("missing", { address: "10.0.0.1" })).toBeNull();
  });

  it("changing the device of an address drops its port", () => {
    const sw = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const r = s().addDevice(tpl("router"), { x: 400, y: 0 });
    const lan = s().addNetwork({ name: "lan", ipv4Cidr: "10.0.20.0/24" });
    const port = device(sw)?.ports[0]?.id as string;
    const a = s().addAddress(lan, { address: "10.0.20.5", deviceId: sw, portId: port }) as string;
    s().updateAddress(a, { deviceId: r });
    expect(net(lan)?.addresses?.[0]).toEqual({ id: a, address: "10.0.20.5", deviceId: r });
    s().updateAddress(a, { deviceId: undefined, portId: port });
    expect(net(lan)?.addresses?.[0]).toEqual({ id: a, address: "10.0.20.5" });
  });

  it("adds, edits and removes ranges", () => {
    const lan = s().addNetwork({ name: "lan", ipv4Cidr: "10.0.20.0/24" });
    const r = s().addRange(lan, {
      start: "10.0.20.100",
      end: "10.0.20.200",
      purpose: "dhcp",
    }) as string;
    expect(nextFreeAddress(net(lan) ?? {})).toBe("10.0.20.1");
    s().updateRange(r, { end: "10.0.20.150", description: "pool" });
    expect(net(lan)?.ranges?.[0]).toMatchObject({ end: "10.0.20.150", description: "pool" });
    s().removeRanges([r]);
    expect(net(lan)?.ranges).toBeUndefined();
  });

  it("removing a device clears assignments but keeps the addresses", () => {
    const sw = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const lan = s().addNetwork({ name: "lan", ipv4Cidr: "10.0.20.0/24" });
    const port = device(sw)?.ports[0]?.id as string;
    s().addAddress(lan, { address: "10.0.20.5", deviceId: sw, portId: port });
    s().removeDevices([sw]);
    expect(net(lan)?.addresses).toEqual([{ id: expect.any(String), address: "10.0.20.5" }]);
    expect(validateSemantics(doc()).filter((p) => p.code === "SEM002")).toEqual([]);
  });

  it("removing ports by resizing clears the port assignment", () => {
    const sw = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const lan = s().addNetwork({ name: "lan", ipv4Cidr: "10.0.20.0/24" });
    const rj45 = (device(sw)?.ports ?? []).filter((p) => p.connector === "rj45");
    const last = rj45.at(-1)?.id as string;
    const first = rj45[0]?.id as string;
    const lastAddr = s().addAddress(lan, {
      address: "10.0.20.5",
      deviceId: sw,
      portId: last,
    }) as string;
    const firstAddr = s().addAddress(lan, {
      address: "10.0.20.6",
      deviceId: sw,
      portId: first,
    }) as string;
    expect(s().resizePortSet(sw, "rj45", 1).ok).toBe(true);
    const addresses = net(lan)?.addresses ?? [];
    expect(addresses.find((x) => x.id === lastAddr)).toEqual({
      id: lastAddr,
      address: "10.0.20.5",
      deviceId: sw,
    });
    expect(addresses.find((x) => x.id === firstAddr)?.portId).toBe(first);
    expect(validateSemantics(doc()).filter((p) => p.code === "SEM002")).toEqual([]);
  });
});

describe("selectProblem for network-only problems", () => {
  it("opens the networks manager on the network", () => {
    const lan = s().addNetwork({ name: "lan", ipv4Cidr: "10.0.20.0/24" });
    s().addAddress(lan, { address: "192.168.1.1" });
    const problem = validateSemantics(doc()).find((p) => p.code === "SEM109") as Problem;
    expect(problem).toBeDefined();
    expect(networkIdForProblem(doc(), problem)).toBe(lan);
    s().selectProblem(problem);
    expect(s().ui.networksDialog).toEqual({ open: true, networkId: lan });
    s().closeNetworks();
    expect(s().ui.networksDialog.open).toBe(false);
  });

  it("finds the network from the JSON pointer when ids do not name it", () => {
    const lan = s().addNetwork({ name: "lan" });
    expect(
      networkIdForProblem(doc(), { entityIds: [], path: "/networks/0/addresses/3/address" }),
    ).toBe(lan);
    expect(networkIdForProblem(doc(), { entityIds: [], path: "/devices/0" })).toBeUndefined();
  });
});

describe("copy / paste keeps IPAM out", () => {
  it("never copies address assignments", () => {
    const sw = s().addDevice(tpl("switch"), { x: 0, y: 0 });
    const lan = s().addNetwork({ name: "lan", ipv4Cidr: "10.0.20.0/24" });
    s().addAddress(lan, { address: "10.0.20.5", deviceId: sw });
    const fragment = extractFragment(doc(), { deviceIds: [sw], groupIds: [] });
    expect(JSON.stringify(fragment)).not.toContain("10.0.20.5");
    const other = createEditorStore(createDocument("Other"));
    other.getState().paste(fragment);
    for (const n of other.getState().doc.networks) {
      expect(n.addresses).toBeUndefined();
      expect(n.ranges).toBeUndefined();
    }
    expect(pasteFragment).toBeTypeOf("function");
  });
});
