import {
  type IpAddress,
  type IpRange,
  type Network,
  normalizeIp,
  type Port,
  parseCidr,
  parseIp,
} from "@netstack/format";

/**
 * Pure model of the Networks manager and the VLAN UI: validation of form input, utilization
 * numbers and the compact VLAN label of a port. No React in here.
 */

export const NETWORK_COLORS = [
  "#38bdf8",
  "#22c55e",
  "#f59e0b",
  "#ef4444",
  "#a78bfa",
  "#ec4899",
  "#14b8a6",
  "#f97316",
] as const;

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
export const isHexColor = (s: string) => HEX_COLOR.test(s);

/** Color that has not been used by another network yet (cycles through the presets). */
export function nextNetworkColor(networks: readonly Pick<Network, "color">[]): string {
  const used = new Set(networks.map((n) => n.color?.toLowerCase()));
  return (
    NETWORK_COLORS.find((c) => !used.has(c)) ?? NETWORK_COLORS[networks.length % 8] ?? "#38bdf8"
  );
}

export const IP_STATUSES = ["active", "reserved", "dhcp", "deprecated"] as const;
export const RANGE_PURPOSES = ["dhcp", "static", "reserved"] as const;

// --- network form --------------------------------------------------------------------------------

export type NetworkField = "name" | "vlanId" | "ipv4Cidr" | "ipv6Cidr" | "color" | "description";

export interface NetworkFormValues {
  name: string;
  vlanId: string;
  ipv4Cidr: string;
  ipv6Cidr: string;
  color: string;
  description: string;
}

export function networkFormValues(n: Network): NetworkFormValues {
  return {
    name: n.name,
    vlanId: n.vlanId === undefined ? "" : String(n.vlanId),
    ipv4Cidr: n.ipv4Cidr ?? "",
    ipv6Cidr: n.ipv6Cidr ?? "",
    color: n.color ?? "",
    description: n.description ?? "",
  };
}

/** Error message for a raw network field value, or undefined when acceptable. */
export function validateNetworkField(field: NetworkField, raw: string): string | undefined {
  const v = raw.trim();
  switch (field) {
    case "name":
      return v ? undefined : "Name is required";
    case "vlanId":
      if (!v) return undefined;
      return /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 4094
        ? undefined
        : "VLAN id is a whole number from 1 to 4094";
    case "ipv4Cidr": {
      if (!v) return undefined;
      const c = parseCidr(v);
      return c?.family === 4 ? undefined : "Enter an IPv4 CIDR like 10.0.20.0/24";
    }
    case "ipv6Cidr": {
      if (!v) return undefined;
      const c = parseCidr(v);
      return c?.family === 6 ? undefined : "Enter an IPv6 CIDR like fd00:20::/64";
    }
    case "color":
      return !v || isHexColor(v) ? undefined : "Use a hex color like #38bdf8";
    default:
      return undefined;
  }
}

/** The patch that applies `raw` to `network` for one field, or null when invalid or unchanged. */
export function networkFieldPatch(
  network: Network,
  field: NetworkField,
  raw: string,
): Partial<Omit<Network, "id" | "addresses" | "ranges">> | null {
  if (validateNetworkField(field, raw)) return null;
  const v = raw.trim();
  const current = networkFormValues(network)[field];
  if (current === v) return null;
  switch (field) {
    case "name":
      return { name: v };
    case "vlanId":
      return { vlanId: v === "" ? undefined : Number(v) };
    case "ipv4Cidr":
      return { ipv4Cidr: v === "" ? undefined : v };
    case "ipv6Cidr":
      return { ipv6Cidr: v === "" ? undefined : v };
    case "color":
      return { color: v === "" ? undefined : v };
    case "description":
      return { description: v === "" ? undefined : v };
  }
}

// --- addresses and ranges -----------------------------------------------------------------------

export interface InputIssue {
  level: "error" | "warning";
  message: string;
}

const cidrFor = (network: Pick<Network, "ipv4Cidr" | "ipv6Cidr">, family: 4 | 6) =>
  family === 4 ? network.ipv4Cidr : network.ipv6Cidr;

function inCidr(value: bigint, family: 4 | 6, cidr: string | undefined): boolean | undefined {
  const c = cidr ? parseCidr(cidr) : undefined;
  if (c?.family !== family) return undefined;
  const bits = family === 4 ? 32n : 128n;
  const last = c.base | ((1n << (bits - BigInt(c.prefix))) - 1n);
  return value >= c.base && value <= last;
}

/**
 * Checks one address typed for `network`. Invalid text is an error (not written); an address
 * outside the network's CIDR, or already documented there, is a warning (the Problems panel reports
 * it as well). `selfId` excludes the address being edited from the duplicate check.
 */
export function checkAddress(
  network: Pick<Network, "ipv4Cidr" | "ipv6Cidr" | "addresses">,
  text: string,
  selfId?: string,
): InputIssue | undefined {
  const v = text.trim();
  if (!v) return { level: "error", message: "Address is required" };
  const ip = parseIp(v);
  if (!ip) return { level: "error", message: "Not a valid IPv4 or IPv6 address" };
  const cidr = cidrFor(network, ip.family);
  if (!cidr) {
    return { level: "warning", message: `Network has no IPv${ip.family} CIDR` };
  }
  if (inCidr(ip.value, ip.family, cidr) === false) {
    return { level: "warning", message: `Outside ${cidr}` };
  }
  const canonical = normalizeIp(v);
  const dup = network.addresses?.some(
    (a) => a.id !== selfId && normalizeIp(a.address) === canonical,
  );
  if (dup) return { level: "warning", message: "Already documented in this network" };
  return undefined;
}

/** Checks one range typed for `network`; see {@link checkAddress}. */
export function checkRange(
  network: Pick<Network, "ipv4Cidr" | "ipv6Cidr">,
  start: string,
  end: string,
): InputIssue | undefined {
  const s = parseIp(start.trim());
  const e = parseIp(end.trim());
  if (!start.trim() || !end.trim())
    return { level: "error", message: "Start and end are required" };
  if (!s) return { level: "error", message: "Start is not a valid IP address" };
  if (!e) return { level: "error", message: "End is not a valid IP address" };
  if (s.family !== e.family) return { level: "error", message: "Start and end differ in family" };
  if (s.value > e.value) return { level: "error", message: "Start is after end" };
  const cidr = cidrFor(network, s.family);
  if (!cidr) return { level: "warning", message: `Network has no IPv${s.family} CIDR` };
  if (inCidr(s.value, s.family, cidr) === false || inCidr(e.value, e.family, cidr) === false) {
    return { level: "warning", message: `Outside ${cidr}` };
  }
  return undefined;
}

/** Number of addresses in a range (both ends inclusive); undefined when it cannot be computed. */
export function rangeSize(range: Pick<IpRange, "start" | "end">): bigint | undefined {
  const s = parseIp(range.start);
  const e = parseIp(range.end);
  if (!s || !e || s.family !== e.family || s.value > e.value) return undefined;
  return e.value - s.value + 1n;
}

export interface Utilization {
  used: number;
  usable: number;
  /** used / usable, 0 to 1 (0 when nothing is usable). */
  ratio: number;
  /** "ok" below 70 %, "warn" below 90 %, else "full". */
  level: "ok" | "warn" | "full";
}

/**
 * IPv4 utilization: distinct usable host addresses covered by documented addresses and ranges,
 * out of the usable hosts of the CIDR (network and broadcast excluded above /30). Undefined for a
 * network without an IPv4 CIDR.
 */
export function ipv4Utilization(
  network: Pick<Network, "ipv4Cidr" | "ipv6Cidr" | "addresses" | "ranges">,
): Utilization | undefined {
  const c = network.ipv4Cidr ? parseCidr(network.ipv4Cidr) : undefined;
  if (c?.family !== 4) return undefined;
  const size = 1n << BigInt(32 - c.prefix);
  const first = c.prefix >= 31 ? c.base : c.base + 1n;
  const last = c.prefix >= 31 ? c.base + size - 1n : c.base + size - 2n;
  const usable = Number(last - first + 1n);
  const intervals: [bigint, bigint][] = [];
  for (const a of network.addresses ?? []) {
    const ip = parseIp(a.address);
    if (ip?.family === 4) intervals.push([ip.value, ip.value]);
  }
  for (const r of network.ranges ?? []) {
    const s = parseIp(r.start);
    const e = parseIp(r.end);
    if (s?.family === 4 && e?.family === 4 && s.value <= e.value)
      intervals.push([s.value, e.value]);
  }
  intervals.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  let used = 0n;
  let cursor = first;
  for (const [s, e] of intervals) {
    const from = s > cursor ? s : cursor;
    const to = e < last ? e : last;
    if (to >= from) {
      used += to - from + 1n;
      cursor = to + 1n;
    }
  }
  const usedN = Number(used);
  const ratio = usable > 0 ? Math.min(1, usedN / usable) : 0;
  return {
    used: usedN,
    usable,
    ratio,
    level: ratio >= 0.9 ? "full" : ratio >= 0.7 ? "warn" : "ok",
  };
}

/** "10.0.20.0/24, fd00:20::/64" */
export function cidrsText(n: Pick<Network, "ipv4Cidr" | "ipv6Cidr">): string {
  return [n.ipv4Cidr, n.ipv6Cidr].filter(Boolean).join(", ");
}

// --- VLAN labels ---------------------------------------------------------------------------------

/** "lan(20)": network name and VLAN id; the raw id when the network is gone. */
export function networkTag(network: Network | undefined, id: string): string {
  if (!network) return id;
  return network.vlanId === undefined ? network.name : `${network.name}(${network.vlanId})`;
}

/** "U lan(20) · T iot(30),lab(40)"; empty string for a port without VLANs. */
export function portVlanLabel(
  port: Pick<Port, "vlan">,
  networks: ReadonlyMap<string, Network>,
): string {
  const vlan = port.vlan;
  if (!vlan) return "";
  const parts: string[] = [];
  if (vlan.untaggedNetworkId) {
    parts.push(`U ${networkTag(networks.get(vlan.untaggedNetworkId), vlan.untaggedNetworkId)}`);
  }
  if (vlan.taggedNetworkIds?.length) {
    parts.push(
      `T ${vlan.taggedNetworkIds.map((id) => networkTag(networks.get(id), id)).join(",")}`,
    );
  }
  return parts.join(" · ");
}

// --- address listing -----------------------------------------------------------------------------

export interface AddressEntry {
  network: Network;
  address: IpAddress;
}

/** IPAM addresses assigned to `deviceId`, in document order. */
export function addressesOfDevice(networks: readonly Network[], deviceId: string): AddressEntry[] {
  return networks.flatMap((network) =>
    (network.addresses ?? [])
      .filter((a) => a.deviceId === deviceId)
      .map((address) => ({ network, address })),
  );
}
