import { describe, expect, it } from "vitest";
import {
  cidrSize,
  compareIp,
  formatIp,
  ipInCidr,
  ipVersion,
  nextFreeAddress,
  normalizeIp,
  parseCidr,
  parseIp,
} from "./index";

describe("parseIp", () => {
  it("parses IPv4", () => {
    expect(parseIp("0.0.0.1")).toEqual({ family: 4, value: 1n });
    expect(parseIp("255.255.255.255")).toEqual({ family: 4, value: 4294967295n });
    expect(parseIp(" 10.0.0.1 ")?.value).toBe(167772161n);
  });
  it.each(["1.2.3", "1.2.3.4.5", "1.2.3.x", "256.1.1.1", "1..2.3", "", "1.2.3.4/24", "1.2.3.1234"])(
    "rejects IPv4 %j",
    (t) => expect(parseIp(t)).toBeUndefined(),
  );
  it("parses IPv6 forms", () => {
    expect(parseIp("::")?.value).toBe(0n);
    expect(parseIp("::1")?.value).toBe(1n);
    expect(parseIp("1::")?.value).toBe(1n << 112n);
    expect(parseIp("2001:db8::1")?.value).toBe(parseIp("2001:0DB8:0:0:0:0:0:1")?.value);
    expect(parseIp("1:2:3:4:5:6:7:8")?.family).toBe(6);
    expect(parseIp("::ffff:1.2.3.4")?.value).toBe(0xffff01020304n);
    expect(parseIp("64:ff9b::192.0.2.1")?.value).toBe(0x64ff9b0000000000000000c0000201n);
    expect(parseIp("1:2:3:4:5:6:1.2.3.4")?.value).toBe(0x00010002000300040005000601020304n);
    expect(parseIp("1:2:3:4:5::8")?.family).toBe(6);
  });
  it.each([
    ":",
    ":::",
    "1::2::3",
    "1:2:3:4:5:6:7",
    "1:2:3:4:5:6:7:8:9",
    "1:2:3:4:5:6:7::8", // "::" must cover at least one group... 8 groups + ::
    "12345::1",
    "g::1",
    ":1:2:3:4:5:6:7",
    "1:2:3:4:5:6:7:",
    "::1.2.3",
    "1.2.3.4::",
    "1:1.2.3.4:5::",
    "fe80::1%eth0",
    "1:2:3:4:5:6:7:1.2.3.4",
  ])("rejects IPv6 %j", (t) => expect(parseIp(t)).toBeUndefined());
});

describe("formatIp / normalizeIp (RFC 5952)", () => {
  it.each([
    ["10.0.0.1", "10.0.0.1"],
    ["2001:0db8:0000:0000:0000:0000:0000:0001", "2001:db8::1"],
    ["2001:DB8::1", "2001:db8::1"],
    ["0:0:0:0:0:0:0:0", "::"],
    ["0:0:0:0:0:0:0:1", "::1"],
    ["1:0:0:0:0:0:0:0", "1::"],
    ["2001:db8:0:0:1:0:0:1", "2001:db8::1:0:0:1"], // first of the equal longest runs
    ["2001:db8:0:1:0:0:0:1", "2001:db8:0:1::1"], // the longest run wins
    ["2001:db8:0:1:1:1:1:1", "2001:db8:0:1:1:1:1:1"], // a single zero group is not compressed
    ["::ffff:1.2.3.4", "::ffff:1.2.3.4"],
    ["::FFFF:102:304", "::ffff:1.2.3.4"],
    ["fd00:0:0:0:0:0:0:abcd", "fd00::abcd"],
  ])("%s -> %s", (input, expected) => expect(normalizeIp(input)).toBe(expected));
  it("returns undefined for invalid input", () => expect(normalizeIp("nope")).toBeUndefined());
  it("round-trips", () => {
    const ip = parseIp("fe80::1234:5678");
    expect(ip && parseIp(formatIp(ip))).toEqual(ip);
  });
});

describe("ipVersion", () => {
  it("detects the family", () => {
    expect(ipVersion("1.2.3.4")).toBe(4);
    expect(ipVersion("::1")).toBe(6);
    expect(ipVersion("x")).toBeUndefined();
  });
});

describe("parseCidr / ipInCidr / cidrSize", () => {
  it("masks host bits", () => {
    expect(parseCidr("10.1.2.3/8")).toEqual({ family: 4, base: 10n << 24n, prefix: 8 });
    expect(parseCidr("fd00:10::5/64")).toEqual({
      family: 6,
      base: parseIp("fd00:10::")?.value,
      prefix: 64,
    });
  });
  it.each([
    "10.0.0.0/33",
    "10.0.0.0",
    "bad/8",
    "10.0.0.0/8/1",
    "::/129",
    "10.0.0.0/",
    "10.0.0.0/-1",
  ])("rejects %j", (t) => expect(parseCidr(t)).toBeUndefined());
  const cases: [string, string, boolean | undefined][] = [
    ["10.0.0.1", "10.0.0.0/24", true],
    ["10.0.0.255", "10.0.0.0/24", true],
    ["10.0.1.0", "10.0.0.0/24", false],
    ["10.0.0.0", "10.0.0.0/32", true],
    ["10.0.0.1", "10.0.0.0/32", false],
    ["8.8.8.8", "0.0.0.0/0", true],
    ["255.255.255.255", "192.168.0.0/16", false],
    ["172.31.255.1", "172.16.0.0/12", true],
    ["172.32.0.1", "172.16.0.0/12", false],
    ["192.168.1.130", "192.168.1.200/25", true], // host bits in the CIDR are masked
    ["256.1.1.1", "10.0.0.0/8", undefined],
    ["10.0.0.1", "10.0.0.0/33", undefined],
    ["10.0.0.1", "10.0.0.0", undefined],
    ["fd00:10::5", "fd00:10::/64", true],
    ["fd00:10:0:1::5", "fd00:10::/64", false],
    ["fd00:10:0:0:ffff:ffff:ffff:ffff", "fd00:10::/64", true],
    ["::1", "::/0", true],
    ["::1", "::1/128", true],
    ["::2", "::1/128", false],
    ["10.0.0.1", "fd00::/8", false], // other family
    ["fd00::1", "10.0.0.0/8", false],
    ["zz::1", "fd00::/8", undefined],
  ];
  it.each(cases)("%s in %s -> %s", (ip, cidr, expected) => {
    expect(ipInCidr(ip, cidr)).toBe(expected);
  });
  it("sizes", () => {
    expect(cidrSize("10.0.0.0/24")).toBe(256n);
    expect(cidrSize("10.0.0.0/32")).toBe(1n);
    expect(cidrSize("0.0.0.0/0")).toBe(1n << 32n);
    expect(cidrSize("fd00::/64")).toBe(1n << 64n);
    expect(cidrSize("x")).toBeUndefined();
  });
});

describe("compareIp", () => {
  it("orders v4 before v6, numerically, invalid last", () => {
    const list = ["fd00::1", "10.0.0.10", "10.0.0.9", "junk", "::1", "9.255.255.255"];
    expect([...list].sort(compareIp)).toEqual([
      "9.255.255.255",
      "10.0.0.9",
      "10.0.0.10",
      "::1",
      "fd00::1",
      "junk",
    ]);
    expect(compareIp("10.0.0.1", "10.0.0.1")).toBe(0);
    expect(compareIp("fd00::1", "FD00:0:0:0:0:0:0:1")).toBe(0);
  });
});

describe("nextFreeAddress", () => {
  it("first host address of an empty network (skips network address)", () => {
    expect(nextFreeAddress({ ipv4Cidr: "10.0.0.0/24" })).toBe("10.0.0.1");
  });
  it("skips used addresses and ranges", () => {
    expect(
      nextFreeAddress({
        ipv4Cidr: "10.0.0.0/24",
        addresses: [{ address: "10.0.0.1" }, { address: "10.0.0.2" }, { address: "10.0.0.50" }],
        ranges: [
          { start: "10.0.0.3", end: "10.0.0.9" },
          { start: "10.0.0.8", end: "10.0.0.20" },
        ],
      }),
    ).toBe("10.0.0.21");
  });
  it("ignores addresses of the other family and malformed ranges", () => {
    expect(
      nextFreeAddress({
        ipv4Cidr: "10.0.0.0/24",
        addresses: [{ address: "fd00::1" }, { address: "junk" }],
        ranges: [{ start: "10.0.0.9", end: "10.0.0.2" }],
      }),
    ).toBe("10.0.0.1");
  });
  it("skips broadcast for IPv4 up to /30; /31 and /32 use all addresses", () => {
    expect(
      nextFreeAddress({
        ipv4Cidr: "10.0.0.0/30",
        addresses: [{ address: "10.0.0.1" }, { address: "10.0.0.2" }],
      }),
    ).toBeUndefined();
    expect(nextFreeAddress({ ipv4Cidr: "10.0.0.0/31" })).toBe("10.0.0.0");
    expect(nextFreeAddress({ ipv4Cidr: "10.0.0.0/31", addresses: [{ address: "10.0.0.0" }] })).toBe(
      "10.0.0.1",
    );
    expect(nextFreeAddress({ ipv4Cidr: "10.0.0.5/32" })).toBe("10.0.0.5");
  });
  it("falls back to IPv6 when IPv4 is exhausted or absent", () => {
    expect(nextFreeAddress({ ipv6Cidr: "fd00:10::/64" })).toBe("fd00:10::1");
    expect(
      nextFreeAddress({
        ipv4Cidr: "10.0.0.0/30",
        ipv6Cidr: "fd00:10::/64",
        addresses: [{ address: "10.0.0.1" }, { address: "10.0.0.2" }, { address: "fd00:10::1" }],
      }),
    ).toBe("fd00:10::2");
  });
  it("undefined without a usable CIDR", () => {
    expect(nextFreeAddress({})).toBeUndefined();
    expect(nextFreeAddress({ ipv4Cidr: "garbage" })).toBeUndefined();
  });
});
