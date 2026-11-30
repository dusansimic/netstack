import type {
  IpAddress,
  IpRange,
  NetstackDocument,
  Network,
  VlanAssignment,
} from "@netstack/format";

/**
 * Pure mutations of networks, VLAN assignments and IPAM data. Like doc-ops they take an immer
 * draft; the store wraps each in one history entry. No imports from doc-ops (doc-ops imports us).
 */

export type NetworkPatch = Partial<Omit<Network, "id" | "addresses" | "ranges">>;

const stem = "network";

/** `network-1`, `network-2`, ...: the first name no network uses. */
export function defaultNetworkName(doc: Pick<NetstackDocument, "networks">): string {
  const taken = new Set(doc.networks.map((n) => n.name));
  let n = 1;
  while (taken.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

/** Lowest VLAN id (1-4094) no network uses, or undefined when all are taken. */
export function nextFreeVlanId(doc: Pick<NetstackDocument, "networks">): number | undefined {
  const used = new Set(doc.networks.flatMap((n) => (n.vlanId === undefined ? [] : [n.vlanId])));
  for (let v = 1; v <= 4094; v++) if (!used.has(v)) return v;
  return undefined;
}

export function addNetwork(doc: NetstackDocument, network: Network): void {
  doc.networks.push({ ...network });
}

/** Patches a network; an `undefined` value deletes the key. Returns false for an unknown id. */
export function updateNetwork(doc: NetstackDocument, id: string, patch: NetworkPatch): boolean {
  const network = doc.networks.find((n) => n.id === id);
  if (!network) return false;
  const target = network as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (key === "name") {
      if (typeof value === "string" && value !== "") target[key] = value;
    } else if (value === undefined || value === "") delete target[key];
    else if (target[key] !== value) target[key] = value;
  }
  return true;
}

/** What refers to a network: ports, device management settings, logical links and IPAM data. */
export interface NetworkReferences {
  untaggedPorts: number;
  taggedPorts: number;
  mgmtDevices: number;
  logicalLinks: number;
  addresses: number;
  ranges: number;
}

export function networkReferences(doc: NetstackDocument, networkId: string): NetworkReferences {
  let untaggedPorts = 0;
  let taggedPorts = 0;
  let mgmtDevices = 0;
  for (const d of doc.devices) {
    if (d.mgmt?.networkId === networkId) mgmtDevices++;
    for (const p of d.ports) {
      if (p.vlan?.untaggedNetworkId === networkId) untaggedPorts++;
      if (p.vlan?.taggedNetworkIds?.includes(networkId)) taggedPorts++;
    }
  }
  const network = doc.networks.find((n) => n.id === networkId);
  return {
    untaggedPorts,
    taggedPorts,
    mgmtDevices,
    logicalLinks: doc.logicalLinks.filter((l) => l.networkId === networkId).length,
    addresses: network?.addresses?.length ?? 0,
    ranges: network?.ranges?.length ?? 0,
  };
}

/**
 * Removes networks and clears every reference to them: port VLANs (an emptied `vlan` object goes
 * too), management network, logical link network. IPAM data is part of the network and goes with it.
 */
export function removeNetworks(doc: NetstackDocument, ids: Iterable<string>): void {
  const gone = new Set(ids);
  for (const id of [...gone]) if (!doc.networks.some((n) => n.id === id)) gone.delete(id);
  if (gone.size === 0) return;
  for (const d of doc.devices) {
    if (d.mgmt?.networkId && gone.has(d.mgmt.networkId)) {
      delete d.mgmt.networkId;
      if (Object.keys(d.mgmt).length === 0) delete d.mgmt;
    }
    for (const p of d.ports) {
      const vlan = p.vlan;
      if (!vlan) continue;
      if (vlan.untaggedNetworkId && gone.has(vlan.untaggedNetworkId)) delete vlan.untaggedNetworkId;
      if (vlan.taggedNetworkIds?.some((id) => gone.has(id))) {
        const rest = vlan.taggedNetworkIds.filter((id) => !gone.has(id));
        if (rest.length > 0) vlan.taggedNetworkIds = rest;
        else delete vlan.taggedNetworkIds;
      }
      if (Object.keys(vlan).length === 0) delete p.vlan;
    }
  }
  for (const l of doc.logicalLinks) {
    if (l.networkId && gone.has(l.networkId)) delete l.networkId;
  }
  doc.networks = doc.networks.filter((n) => !gone.has(n.id));
}

// ---------------------------------------------------------------------------------------------
// IPAM

function dropEmptyIpam(network: Network): void {
  if (network.addresses?.length === 0) delete network.addresses;
  if (network.ranges?.length === 0) delete network.ranges;
}

/** Adds an address to a network; false (nothing changed) for an unknown network. */
export function addAddress(doc: NetstackDocument, networkId: string, address: IpAddress): boolean {
  const network = doc.networks.find((n) => n.id === networkId);
  if (!network) return false;
  network.addresses = [...(network.addresses ?? []), { ...address }];
  return true;
}

function findAddress(doc: NetstackDocument, id: string): IpAddress | undefined {
  for (const n of doc.networks) {
    const a = n.addresses?.find((x) => x.id === id);
    if (a) return a;
  }
  return undefined;
}

/** Patches an address; an `undefined` value deletes the key. `portId` never outlives `deviceId`. */
export function updateAddress(
  doc: NetstackDocument,
  id: string,
  patch: Partial<Omit<IpAddress, "id">>,
): boolean {
  const address = findAddress(doc, id);
  if (!address) return false;
  const target = address as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === "") delete target[key];
    else if (target[key] !== value) target[key] = value;
  }
  if ("deviceId" in patch && patch.deviceId !== undefined && !("portId" in patch)) {
    // Another device: the old port does not belong to it.
    delete address.portId;
  }
  if (!address.deviceId) delete address.portId;
  return true;
}

export function removeAddresses(doc: NetstackDocument, ids: Iterable<string>): void {
  const gone = new Set(ids);
  for (const n of doc.networks) {
    if (!n.addresses?.some((a) => gone.has(a.id))) continue;
    n.addresses = n.addresses.filter((a) => !gone.has(a.id));
    dropEmptyIpam(n);
  }
}

export function addRange(doc: NetstackDocument, networkId: string, range: IpRange): boolean {
  const network = doc.networks.find((n) => n.id === networkId);
  if (!network) return false;
  network.ranges = [...(network.ranges ?? []), { ...range }];
  return true;
}

export function updateRange(
  doc: NetstackDocument,
  id: string,
  patch: Partial<Omit<IpRange, "id">>,
): boolean {
  for (const n of doc.networks) {
    const range = n.ranges?.find((r) => r.id === id);
    if (!range) continue;
    const target = range as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === "") delete target[key];
      else if (target[key] !== value) target[key] = value;
    }
    return true;
  }
  return false;
}

export function removeRanges(doc: NetstackDocument, ids: Iterable<string>): void {
  const gone = new Set(ids);
  for (const n of doc.networks) {
    if (!n.ranges?.some((r) => gone.has(r.id))) continue;
    n.ranges = n.ranges.filter((r) => !gone.has(r.id));
    dropEmptyIpam(n);
  }
}

/** Removes the device (and port) assignment of IPAM addresses pointing at `deviceIds`; addresses stay. */
export function clearAddressDevices(doc: NetstackDocument, deviceIds: ReadonlySet<string>): void {
  if (deviceIds.size === 0) return;
  for (const n of doc.networks) {
    for (const a of n.addresses ?? []) {
      if (a.deviceId && deviceIds.has(a.deviceId)) {
        delete a.deviceId;
        delete a.portId;
      }
    }
  }
}

/** Removes the port assignment of IPAM addresses on ports of `deviceId` that no longer exist. */
export function clearAddressPorts(doc: NetstackDocument, deviceId: string): void {
  const device = doc.devices.find((d) => d.id === deviceId);
  if (!device) return;
  const ports = new Set(device.ports.map((p) => p.id));
  for (const n of doc.networks) {
    for (const a of n.addresses ?? []) {
      if (a.deviceId === deviceId && a.portId && !ports.has(a.portId)) delete a.portId;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Port VLANs

export interface PortVlanEdit {
  /** `null` clears the untagged network, `undefined` leaves it alone. */
  untaggedNetworkId?: string | null;
  /** The complete tagged list (empty clears it), `undefined` leaves it alone. */
  taggedNetworkIds?: readonly string[];
}

/**
 * Sets VLAN membership of several ports of one device at once. Unknown networks are ignored; a
 * network that becomes the untagged one is dropped from the tagged list of that port. An emptied
 * `vlan` object is removed. Returns the number of ports whose assignment changed.
 */
export function setPortVlans(
  doc: NetstackDocument,
  deviceId: string,
  portIds: readonly string[],
  edit: PortVlanEdit,
): number {
  const device = doc.devices.find((d) => d.id === deviceId);
  if (!device) return 0;
  const known = new Set(doc.networks.map((n) => n.id));
  const wanted = new Set(portIds);
  let changed = 0;
  for (const port of device.ports) {
    if (!wanted.has(port.id)) continue;
    const before = JSON.stringify(port.vlan ?? null);
    const vlan: VlanAssignment = { ...port.vlan };
    if (edit.untaggedNetworkId === null) delete vlan.untaggedNetworkId;
    else if (edit.untaggedNetworkId !== undefined && known.has(edit.untaggedNetworkId)) {
      vlan.untaggedNetworkId = edit.untaggedNetworkId;
    }
    if (edit.taggedNetworkIds !== undefined) {
      const tagged = [...new Set(edit.taggedNetworkIds)].filter((id) => known.has(id));
      if (tagged.length > 0) vlan.taggedNetworkIds = tagged;
      else delete vlan.taggedNetworkIds;
    }
    if (vlan.untaggedNetworkId && vlan.taggedNetworkIds?.includes(vlan.untaggedNetworkId)) {
      const rest = vlan.taggedNetworkIds.filter((id) => id !== vlan.untaggedNetworkId);
      if (rest.length > 0) vlan.taggedNetworkIds = rest;
      else delete vlan.taggedNetworkIds;
    }
    const next = Object.keys(vlan).length > 0 ? vlan : undefined;
    if (JSON.stringify(next ?? null) === before) continue;
    if (next) port.vlan = next;
    else delete port.vlan;
    changed++;
  }
  return changed;
}
