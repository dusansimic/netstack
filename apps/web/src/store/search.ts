import type { Device, NetstackDocument } from "@netstack/format";

export interface SearchHit {
  deviceId: string;
  portId?: string;
  /** "core-sw" or "core-sw:SFP+1". */
  label: string;
  /** What matched, e.g. "ipv4 10.0.0.2" or "port label uplink". */
  detail: string;
  score: number;
}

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

/**
 * Case-insensitive substring search over devices (name, hostname, management IPs, model, vendor,
 * serial, asset tag, tags) and their ports (name, label). Name matches rank first, prefix matches
 * before inner ones, devices before ports. At most 20 hits.
 */
export function searchDocument(doc: Pick<NetstackDocument, "devices">, query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const d of doc.devices) {
    let best: { field: string; value: string; score: number } | undefined;
    for (const [field, value] of deviceFields(d)) {
      const at = value?.toLowerCase().indexOf(q) ?? -1;
      if (value === undefined || at < 0) continue;
      const score = (field === "name" ? 0 : 10) + (at === 0 ? 0 : 5);
      if (!best || score < best.score) best = { field, value, score };
    }
    if (best) {
      hits.push({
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
        hits.push({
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
  // Array.prototype.sort is stable: document order is kept among equal scores.
  return hits.sort((a, b) => a.score - b.score).slice(0, MAX_HITS);
}
