import type { Device, NetstackDocument } from "@netstack/format";

interface HitBase {
  /** "core-sw", "core-sw:SFP+1", "lan", "10.0.20.5". */
  label: string;
  /** What matched, e.g. "ipv4 10.0.0.2" or "port label uplink". */
  detail: string;
  score: number;
}

/** A device or one of its ports. */
export interface DeviceHit extends HitBase {
  kind: "device";
  deviceId: string;
  portId?: string;
}
export interface NetworkHit extends HitBase {
  kind: "network";
  networkId: string;
  deviceId?: undefined;
  portId?: undefined;
}
/** An IPAM address; assigned to a device or not. */
export interface AddressHit extends HitBase {
  kind: "address";
  networkId: string;
  addressId: string;
  deviceId?: string;
  portId?: undefined;
}
export interface CableHit extends HitBase {
  kind: "cable";
  linkId: string;
  deviceId?: undefined;
  portId?: undefined;
}
export interface GroupHit extends HitBase {
  kind: "group";
  groupId: string;
  deviceId?: undefined;
  portId?: undefined;
}
export type SearchHit = DeviceHit | NetworkHit | AddressHit | CableHit | GroupHit;

/** Stable key of a hit (list rendering). */
export function hitKey(hit: SearchHit): string {
  switch (hit.kind) {
    case "device":
      return `device:${hit.deviceId}:${hit.portId ?? ""}`;
    case "network":
      return `network:${hit.networkId}`;
    case "address":
      return `address:${hit.addressId}`;
    case "cable":
      return `cable:${hit.linkId}`;
    case "group":
      return `group:${hit.groupId}`;
  }
}

type SearchableDocument = Pick<NetstackDocument, "devices"> &
  Partial<Pick<NetstackDocument, "networks" | "links" | "groups">>;

const MAX_HITS = 20;

function deviceFields(d: Device): [string, string | undefined][] {
  return [
    ["name", d.name],
    ["hostname", d.hostname],
    ["ipv4", d.mgmt?.ipv4],
    ["ipv6", d.mgmt?.ipv6],
    ["model", d.model],
    ["vendor", d.vendor],
    ["serial", d.serial],
    ["asset tag", d.assetTag],
    ...(d.tags ?? []).map((t): [string, string] => ["tag", t]),
  ];
}

/** The best (lowest score) match of `q` among `fields`; the field named "name" ranks first. */
function bestMatch(
  fields: readonly [string, string | undefined][],
  q: string,
): { field: string; value: string; score: number } | undefined {
  let best: { field: string; value: string; score: number } | undefined;
  for (const [field, value] of fields) {
    const at = value?.toLowerCase().indexOf(q) ?? -1;
    if (value === undefined || at < 0) continue;
    const score = (field === "name" ? 0 : 10) + (at === 0 ? 0 : 5);
    if (!best || score < best.score) best = { field, value, score };
  }
  return best;
}

/**
 * Case-insensitive substring search over devices (name, hostname, management IPs, model, vendor,
 * serial, asset tag, tags) and their ports (name, label), networks (name, VLAN id as "20" or
 * "vlan 20", CIDRs), IPAM addresses (address, DNS name), cables (label) and groups (name). Name
 * matches rank first, prefix matches before inner ones, devices before ports. At most 20 hits.
 */
export function searchDocument(doc: SearchableDocument, query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  const deviceName = new Map(doc.devices.map((d) => [d.id, d.name]));
  const portHits: SearchHit[] = [];
  for (const d of doc.devices) {
    const best = bestMatch(deviceFields(d), q);
    if (best) {
      hits.push({
        kind: "device",
        deviceId: d.id,
        label: d.name,
        detail: best.field === "name" ? d.category : `${best.field} ${best.value}`,
        score: best.score,
      });
    }
    for (const p of d.ports) {
      for (const [field, value] of [
        ["name", p.name],
        ["label", p.label],
      ] as const) {
        const at = value?.toLowerCase().indexOf(q) ?? -1;
        if (value === undefined || at < 0) continue;
        portHits.push({
          kind: "device",
          deviceId: d.id,
          portId: p.id,
          label: `${d.name}:${p.name}`,
          detail: field === "name" ? p.connector : `port label ${value}`,
          score: 100 + (at === 0 ? 0 : 5),
        });
        break;
      }
    }
  }
  for (const g of doc.groups ?? []) {
    const best = bestMatch([["name", g.name]], q);
    if (best) {
      hits.push({
        kind: "group",
        groupId: g.id,
        label: g.name,
        detail: g.kind,
        score: best.score,
      });
    }
  }
  for (const l of doc.links ?? []) {
    const best = bestMatch([["name", l.cable?.label]], q);
    if (best) {
      const a = deviceName.get(l.a.deviceId) ?? l.a.deviceId;
      const b = deviceName.get(l.b.deviceId) ?? l.b.deviceId;
      hits.push({
        kind: "cable",
        linkId: l.id,
        label: best.value,
        detail: `cable ${a} – ${b}`,
        score: best.score,
      });
    }
  }
  for (const n of doc.networks ?? []) {
    const vlan = n.vlanId === undefined ? undefined : String(n.vlanId);
    const best = bestMatch(
      [
        ["name", n.name],
        ["vlan", vlan === undefined ? undefined : `vlan ${vlan}`],
        ["vlan", vlan],
        ["ipv4", n.ipv4Cidr],
        ["ipv6", n.ipv6Cidr],
      ],
      q,
    );
    if (best) {
      hits.push({
        kind: "network",
        networkId: n.id,
        label: n.name,
        detail:
          best.field === "name"
            ? [vlan === undefined ? "" : `VLAN ${vlan}`, n.ipv4Cidr ?? n.ipv6Cidr ?? ""]
                .filter(Boolean)
                .join(" · ") || "network"
            : `${best.field} ${best.value}`,
        score: best.score,
      });
    }
    for (const a of n.addresses ?? []) {
      const m = bestMatch(
        [
          ["address", a.address],
          ["dns", a.dnsName],
        ],
        q,
      );
      if (!m) continue;
      const owner = a.deviceId ? deviceName.get(a.deviceId) : undefined;
      hits.push({
        kind: "address",
        networkId: n.id,
        addressId: a.id,
        ...(a.deviceId ? { deviceId: a.deviceId } : {}),
        label: a.address,
        detail: [m.field === "dns" ? `dns ${m.value}` : undefined, n.name, owner]
          .filter(Boolean)
          .join(" · "),
        score: m.score,
      });
    }
  }
  // Array.prototype.sort is stable: document order is kept among equal scores.
  return [...hits, ...portHits].sort((a, b) => a.score - b.score).slice(0, MAX_HITS);
}
