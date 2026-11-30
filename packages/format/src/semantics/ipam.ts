import type { Network } from "../generated/types";
import { type ParsedCidr, type ParsedIp, parseCidr, parseIp } from "../ip";
import type { Problem } from "../problems";
import { type Ctx, deviceName } from "./context";
import { problem } from "./rules";

const cidrOf = (net: Network, family: 4 | 6): { text?: string; parsed?: ParsedCidr } => {
  const text = family === 4 ? net.ipv4Cidr : net.ipv6Cidr;
  return text ? { text, parsed: parseCidr(text) } : {};
};

const inside = (ip: ParsedIp, c: ParsedCidr): boolean => {
  const hostBits = BigInt((c.family === 4 ? 32 : 128) - c.prefix);
  return (ip.value >> hostBits) << hostBits === c.base;
};

/**
 * Checks one bound of an address or range against the network CIDR of its family. Returns the
 * parsed address when it is valid, or `undefined` after reporting a problem.
 */
function checkBound(
  net: Network,
  text: string,
  what: string,
  path: string,
  ids: string[],
  out: Problem[],
): ParsedIp | undefined {
  const ip = parseIp(text);
  if (!ip) {
    out.push(
      problem(
        "SEM109",
        `${what} "${text}" in network "${net.name}" is not a valid IP address`,
        path,
        [net.id, ...ids],
      ),
    );
    return undefined;
  }
  const { text: cidrText, parsed } = cidrOf(net, ip.family);
  if (cidrText === undefined) {
    out.push(
      problem(
        "SEM109",
        `${what} ${text} is IPv${ip.family} but network "${net.name}" has no IPv${ip.family} CIDR`,
        path,
        [net.id, ...ids],
      ),
    );
  } else if (parsed && !inside(ip, parsed)) {
    out.push(
      problem("SEM109", `${what} ${text} is outside network "${net.name}" (${cidrText})`, path, [
        net.id,
        ...ids,
      ]),
    );
  }
  return ip;
}

/** SEM109: IPAM addresses and ranges outside their network, malformed ranges, overlapping ranges. */
export function ipamBoundsProblems(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  ctx.doc.networks.forEach((net, ni) => {
    net.addresses?.forEach((a, i) => {
      const ids = [a.id, ...(a.deviceId ? [a.deviceId] : [])];
      checkBound(net, a.address, "Address", `/networks/${ni}/addresses/${i}/address`, ids, out);
    });
    const valid: { index: number; id: string; family: 4 | 6; start: bigint; end: bigint }[] = [];
    net.ranges?.forEach((r, i) => {
      const base = `/networks/${ni}/ranges/${i}`;
      const start = checkBound(net, r.start, "Range start", `${base}/start`, [r.id], out);
      const end = checkBound(net, r.end, "Range end", `${base}/end`, [r.id], out);
      if (!start || !end) return;
      if (start.family !== end.family) {
        out.push(
          problem(
            "SEM109",
            `Range ${r.start} - ${r.end} in network "${net.name}" mixes IPv4 and IPv6`,
            `${base}/end`,
            [net.id, r.id],
          ),
        );
        return;
      }
      if (start.value > end.value) {
        out.push(
          problem(
            "SEM109",
            `Range ${r.start} - ${r.end} in network "${net.name}" starts after it ends`,
            `${base}/end`,
            [net.id, r.id],
          ),
        );
        return;
      }
      valid.push({ index: i, id: r.id, family: start.family, start: start.value, end: end.value });
    });
    // Overlaps: sweep each family in start order, compare with the furthest-reaching earlier range.
    for (const family of [4, 6] as const) {
      const list = valid
        .filter((r) => r.family === family)
        .sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : x.index - y.index));
      let reach: (typeof list)[number] | undefined;
      for (const r of list) {
        if (reach && r.start <= reach.end) {
          const [first, second] = reach.index < r.index ? [reach, r] : [r, reach];
          const a = net.ranges?.[first.index];
          const b = net.ranges?.[second.index];
          out.push(
            problem(
              "SEM109",
              `Ranges ${a?.start} - ${a?.end} and ${b?.start} - ${b?.end} overlap in network "${net.name}"`,
              `/networks/${ni}/ranges/${second.index}`,
              [net.id, first.id, second.id],
            ),
          );
        }
        if (!reach || r.end > reach.end) reach = r;
      }
    }
  });
  return out;
}

/** SEM110: duplicate IPAM addresses, clashes with management addresses, static inside DHCP range. */
export function ipamConflictProblems(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  const { doc } = ctx;

  // 1. Same address documented twice anywhere in the document (family + canonical value).
  const seen = new Map<
    string,
    { net: Network; ni: number; i: number; id: string; deviceId?: string; text: string }[]
  >();
  doc.networks.forEach((net, ni) => {
    net.addresses?.forEach((a, i) => {
      const ip = parseIp(a.address);
      if (!ip) return;
      const key = `${ip.family}:${ip.value}`;
      const list = seen.get(key) ?? [];
      list.push({ net, ni, i, id: a.id, deviceId: a.deviceId, text: a.address.trim() });
      seen.set(key, list);
    });
  });
  for (const list of seen.values()) {
    const second = list[1];
    if (!second) continue;
    const where = list.map((u) => `"${u.net.name}"`).join(", ");
    out.push(
      problem(
        "SEM110",
        `IP address ${second.text} is documented ${list.length} times (networks ${where})`,
        `/networks/${second.ni}/addresses/${second.i}/address`,
        [...new Set(list.flatMap((u) => [u.net.id, u.id, ...(u.deviceId ? [u.deviceId] : [])]))],
      ),
    );
  }

  // 2. Address equals the management address of another device than the one it is assigned to.
  const mgmt = new Map<string, { id: string }[]>();
  for (const d of doc.devices) {
    for (const text of [d.mgmt?.ipv4, d.mgmt?.ipv6]) {
      const ip = text ? parseIp(text) : undefined;
      if (!ip) continue;
      const key = `${ip.family}:${ip.value}`;
      const list = mgmt.get(key) ?? [];
      list.push({ id: d.id });
      mgmt.set(key, list);
    }
  }
  doc.networks.forEach((net, ni) => {
    net.addresses?.forEach((a, i) => {
      if (a.deviceId === undefined) return;
      const ip = parseIp(a.address);
      if (!ip) return;
      const owners = mgmt.get(`${ip.family}:${ip.value}`);
      if (!owners || owners.some((o) => o.id === a.deviceId)) return;
      const other = owners[0];
      if (!other) return;
      out.push(
        problem(
          "SEM110",
          `IP address ${a.address.trim()} is assigned to "${deviceName(ctx, a.deviceId)}" but is the management address of "${deviceName(ctx, other.id)}"`,
          `/networks/${ni}/addresses/${i}/address`,
          [net.id, a.id, a.deviceId, other.id],
        ),
      );
    });
  });

  // 3. Address that is not marked dhcp lies inside a dhcp range of its network.
  doc.networks.forEach((net, ni) => {
    const pools = (net.ranges ?? []).flatMap((r) => {
      const s = parseIp(r.start);
      const e = parseIp(r.end);
      return r.purpose === "dhcp" && s && e && s.family === e.family && s.value <= e.value
        ? [{ r, family: s.family, start: s.value, end: e.value }]
        : [];
    });
    if (pools.length === 0) return;
    net.addresses?.forEach((a, i) => {
      if (a.status === "dhcp") return;
      const ip = parseIp(a.address);
      if (!ip) return;
      const pool = pools.find(
        (p) => p.family === ip.family && ip.value >= p.start && ip.value <= p.end,
      );
      if (!pool) return;
      out.push(
        problem(
          "SEM110",
          `IP address ${a.address.trim()} (status ${a.status ?? "unset"}) lies inside DHCP range ${pool.r.start} - ${pool.r.end} of network "${net.name}"`,
          `/networks/${ni}/addresses/${i}/address`,
          [net.id, a.id, pool.r.id, ...(a.deviceId ? [a.deviceId] : [])],
        ),
      );
    });
  });
  return out;
}
