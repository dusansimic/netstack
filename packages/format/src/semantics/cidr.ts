/** Parses a dotted-quad IPv4 address into an unsigned 32-bit number, or `undefined`. */
export function parseIPv4(text: string): number | undefined {
  const parts = text.trim().split(".");
  if (parts.length !== 4) return undefined;
  let n = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return undefined;
    const octet = Number(part);
    if (octet > 255) return undefined;
    n = n * 256 + octet;
  }
  return n;
}

/** Parses "a.b.c.d/len" into network base (masked) and mask. */
export function parseIPv4Cidr(text: string): { base: number; mask: number } | undefined {
  const [addr, len, ...rest] = text.trim().split("/");
  if (addr === undefined || len === undefined || rest.length > 0 || !/^\d{1,2}$/.test(len)) {
    return undefined;
  }
  const prefix = Number(len);
  const ip = parseIPv4(addr);
  if (ip === undefined || prefix > 32) return undefined;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return { base: (ip & mask) >>> 0, mask };
}

/** True when `ip` lies inside `cidr`; `undefined` when either cannot be parsed. */
export function ipv4InCidr(ip: string, cidr: string): boolean | undefined {
  const a = parseIPv4(ip);
  const c = parseIPv4Cidr(cidr);
  if (a === undefined || c === undefined) return undefined;
  return (a & c.mask) >>> 0 === c.base;
}
