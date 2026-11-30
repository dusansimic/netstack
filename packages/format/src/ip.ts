// Pure IPv4/IPv6 helpers shared by the semantic validator and the web app. Addresses are handled
// as `bigint` (32 or 128 bit) plus a family tag; text parsing follows RFC 4291 section 2.2 and
// canonical v6 formatting follows RFC 5952.

export type IpFamily = 4 | 6;

/** A parsed address. */
export interface ParsedIp {
  family: IpFamily;
  value: bigint;
}

/** A parsed CIDR: `base` has the host bits cleared. */
export interface ParsedCidr {
  family: IpFamily;
  base: bigint;
  prefix: number;
}

const BITS: Record<IpFamily, number> = { 4: 32, 6: 128 };
const MAX_V6 = (1n << 128n) - 1n;

function parseV4(text: string): bigint | undefined {
  const parts = text.split(".");
  if (parts.length !== 4) return undefined;
  let n = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return undefined;
    const octet = Number(part);
    if (octet > 255) return undefined;
    n = (n << 8n) | BigInt(octet);
  }
  return n;
}

function parseV6(text: string): bigint | undefined {
  if (!/^[0-9a-fA-F:.]+$/.test(text) || !text.includes(":")) return undefined;
  const halves = text.split("::");
  if (halves.length > 2) return undefined;

  // Parses a colon separated run of groups; an embedded IPv4 address is allowed in last position.
  const groups = (part: string, allowV4: boolean): number[] | undefined => {
    if (part === "") return [];
    const items = part.split(":");
    const out: number[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as string;
      if (item.includes(".")) {
        if (!allowV4 || i !== items.length - 1) return undefined;
        const v4 = parseV4(item);
        if (v4 === undefined) return undefined;
        out.push(Number(v4 >> 16n), Number(v4 & 0xffffn));
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(item)) return undefined;
        out.push(Number.parseInt(item, 16));
      }
    }
    return out;
  };

  const compressed = halves.length === 2;
  const head = groups(halves[0] as string, !compressed);
  if (!head) return undefined;
  let all: number[];
  if (compressed) {
    const tail = groups(halves[1] as string, true);
    if (!tail) return undefined;
    // "::" stands for at least one zero group.
    const fill = 8 - head.length - tail.length;
    if (fill < 1) return undefined;
    all = [...head, ...new Array<number>(fill).fill(0), ...tail];
  } else {
    all = head;
  }
  if (all.length !== 8) return undefined;
  let n = 0n;
  for (const g of all) n = (n << 16n) | BigInt(g);
  return n;
}

/** Parses an IPv4 (dotted quad) or IPv6 (any RFC 4291 text form) address; `undefined` if invalid. */
export function parseIp(text: string): ParsedIp | undefined {
  const t = text.trim();
  const v4 = parseV4(t);
  if (v4 !== undefined) return { family: 4, value: v4 };
  const v6 = parseV6(t);
  if (v6 !== undefined) return { family: 6, value: v6 };
  return undefined;
}

/** `4`, `6`, or `undefined` when the text is not a valid address. */
export function ipVersion(text: string): IpFamily | undefined {
  return parseIp(text)?.family;
}

/** Formats an address: dotted quad for IPv4, RFC 5952 canonical form for IPv6. */
export function formatIp(ip: ParsedIp): string {
  if (ip.family === 4) {
    const v = ip.value;
    return [24n, 16n, 8n, 0n].map((s) => Number((v >> s) & 0xffn)).join(".");
  }
  // IPv4-mapped (::ffff:0:0/96): RFC 5952 section 5 recommends the mixed notation.
  if (ip.value >> 32n === 0xffffn)
    return `::ffff:${formatIp({ family: 4, value: ip.value & 0xffffffffn })}`;
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((ip.value >> BigInt(i * 16)) & 0xffffn));
  // Longest run of zero groups (length >= 2; the first one on ties) becomes "::".
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = (gs: number[]) => gs.map((g) => g.toString(16)).join(":");
  if (bestLen < 2) return hex(groups);
  return `${hex(groups.slice(0, bestStart))}::${hex(groups.slice(bestStart + bestLen))}`;
}

/** Canonical text of an address (v4 dotted quad, v6 RFC 5952), or `undefined` when invalid. */
export function normalizeIp(text: string): string | undefined {
  const ip = parseIp(text);
  return ip ? formatIp(ip) : undefined;
}

/** Parses "address/prefix" (v4 or v6). The returned base has host bits cleared. */
export function parseCidr(text: string): ParsedCidr | undefined {
  const [addr, len, ...rest] = text.trim().split("/");
  if (addr === undefined || len === undefined || rest.length > 0 || !/^\d{1,3}$/.test(len)) {
    return undefined;
  }
  const ip = parseIp(addr);
  if (!ip) return undefined;
  const prefix = Number(len);
  if (prefix > BITS[ip.family]) return undefined;
  const hostBits = BigInt(BITS[ip.family] - prefix);
  return { family: ip.family, base: (ip.value >> hostBits) << hostBits, prefix };
}

/** Last address of a CIDR. */
function cidrLast(cidr: ParsedCidr): bigint {
  const hostBits = BigInt(BITS[cidr.family] - cidr.prefix);
  return cidr.base | ((1n << hostBits) - 1n);
}

/**
 * True when `ip` lies inside `cidr`; `undefined` when either cannot be parsed. An address of the
 * other family is never inside.
 */
export function ipInCidr(ip: string, cidr: string): boolean | undefined {
  const a = parseIp(ip);
  const c = parseCidr(cidr);
  if (!a || !c) return undefined;
  if (a.family !== c.family) return false;
  return a.value >= c.base && a.value <= cidrLast(c);
}

/** Orders addresses: IPv4 before IPv6, then numerically. Unparsable text sorts last, by text. */
export function compareIp(a: string, b: string): number {
  const x = parseIp(a);
  const y = parseIp(b);
  if (!x || !y) {
    if (x) return -1;
    if (y) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (x.family !== y.family) return x.family - y.family;
  return x.value < y.value ? -1 : x.value > y.value ? 1 : 0;
}

/** Number of addresses in a CIDR (2^(bits - prefix)); `undefined` if unparsable. */
export function cidrSize(cidr: string): bigint | undefined {
  const c = parseCidr(cidr);
  return c ? 1n << BigInt(BITS[c.family] - c.prefix) : undefined;
}

/** The part of a Network that nextFreeAddress needs. */
export interface IpamNetworkLike {
  ipv4Cidr?: string;
  ipv6Cidr?: string;
  addresses?: readonly { address: string }[];
  ranges?: readonly { start: string; end: string }[];
}

/** First and last assignable host address of a CIDR. */
function hostBounds(c: ParsedCidr): [bigint, bigint] {
  const last = cidrLast(c);
  if (c.family === 4) {
    // /31 (RFC 3021) and /32 use every address; otherwise skip network and broadcast.
    return c.prefix >= 31 ? [c.base, last] : [c.base + 1n, last - 1n];
  }
  // Skip the subnet-router anycast address except on /127 (RFC 6164) and /128.
  return c.prefix >= 127 ? [c.base, last] : [c.base + 1n, last];
}

function firstFree(c: ParsedCidr, network: IpamNetworkLike): bigint | undefined {
  const [first, last] = hostBounds(c);
  // Blocked intervals of this family, sorted by start.
  const blocked: [bigint, bigint][] = [];
  for (const a of network.addresses ?? []) {
    const ip = parseIp(a.address);
    if (ip?.family === c.family) blocked.push([ip.value, ip.value]);
  }
  for (const r of network.ranges ?? []) {
    const s = parseIp(r.start);
    const e = parseIp(r.end);
    if (s?.family === c.family && e?.family === c.family && s.value <= e.value) {
      blocked.push([s.value, e.value]);
    }
  }
  blocked.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  let candidate = first;
  for (const [s, e] of blocked) {
    if (s > candidate) break;
    if (e >= candidate) candidate = e + 1n;
  }
  return candidate <= last ? candidate : undefined;
}

/**
 * First host address of the network's IPv4 CIDR (else IPv6 CIDR) that is neither documented in
 * `addresses` nor inside any of `ranges`. Skips network and broadcast addresses of IPv4 subnets
 * larger than /31. `undefined` when the network has no CIDR or no free address is left.
 */
export function nextFreeAddress(network: IpamNetworkLike): string | undefined {
  for (const cidr of [network.ipv4Cidr, network.ipv6Cidr]) {
    const c = cidr ? parseCidr(cidr) : undefined;
    if (!c) continue;
    const free = firstFree(c, network);
    if (free !== undefined) return formatIp({ family: c.family, value: free & MAX_V6 });
  }
  return undefined;
}
