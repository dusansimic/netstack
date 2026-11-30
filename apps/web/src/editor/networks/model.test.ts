import type { Network } from "@netstack/format";
import { describe, expect, it } from "vitest";
import {
  checkAddress,
  checkRange,
  cidrsText,
  ipv4Utilization,
  type NetworkFormValues,
  networkFieldPatch,
  networkFormValues,
  nextNetworkColor,
  portVlanLabel,
  rangeSize,
  validateNetworkField,
} from "./model";

const lan: Network = {
  id: "lan",
  name: "lan",
  vlanId: 20,
  ipv4Cidr: "10.0.20.0/24",
  ipv6Cidr: "fd00:20::/64",
};
const iot: Network = { id: "iot", name: "iot", vlanId: 30 };
const bare: Network = { id: "x", name: "x" };
const networks = new Map([lan, iot].map((n) => [n.id, n]));

describe("validateNetworkField", () => {
  it("checks VLAN range, CIDR family and colors", () => {
    expect(validateNetworkField("name", " ")).toBeDefined();
    expect(validateNetworkField("vlanId", "")).toBeUndefined();
    expect(validateNetworkField("vlanId", "4094")).toBeUndefined();
    expect(validateNetworkField("vlanId", "0")).toBeDefined();
    expect(validateNetworkField("vlanId", "4095")).toBeDefined();
    expect(validateNetworkField("vlanId", "2x")).toBeDefined();
    expect(validateNetworkField("ipv4Cidr", "10.0.20.0/24")).toBeUndefined();
    expect(validateNetworkField("ipv4Cidr", "10.0.20.0")).toBeDefined();
    expect(validateNetworkField("ipv4Cidr", "fd00::/64")).toBeDefined();
    expect(validateNetworkField("ipv6Cidr", "fd00::/64")).toBeUndefined();
    expect(validateNetworkField("ipv6Cidr", "10.0.0.0/8")).toBeDefined();
    expect(validateNetworkField("color", "#38bdf8")).toBeUndefined();
    expect(validateNetworkField("color", "blue")).toBeDefined();
  });
});

describe("networkFieldPatch", () => {
  it("returns null for invalid or unchanged input and clears with empty text", () => {
    expect(networkFieldPatch(lan, "vlanId", "20")).toBeNull();
    expect(networkFieldPatch(lan, "vlanId", "9999")).toBeNull();
    expect(networkFieldPatch(lan, "vlanId", "30")).toEqual({ vlanId: 30 });
    expect(networkFieldPatch(lan, "vlanId", "")).toEqual({ vlanId: undefined });
    expect(networkFieldPatch(lan, "name", " core ")).toEqual({ name: "core" });
    expect(networkFieldPatch(lan, "ipv6Cidr", "")).toEqual({ ipv6Cidr: undefined });
  });
  it("form values round-trip", () => {
    const values: NetworkFormValues = networkFormValues(lan);
    expect(values).toMatchObject({ name: "lan", vlanId: "20", color: "" });
  });
});

describe("checkAddress", () => {
  it("rejects invalid text, warns outside the CIDR and on duplicates", () => {
    expect(checkAddress(lan, "")?.level).toBe("error");
    expect(checkAddress(lan, "10.0.20.999")?.level).toBe("error");
    expect(checkAddress(lan, "10.0.20.5")).toBeUndefined();
    expect(checkAddress(lan, "10.0.21.5")).toMatchObject({ level: "warning" });
    expect(checkAddress(lan, "fd00:20::5")).toBeUndefined();
    expect(checkAddress(lan, "fd00:21::5")).toMatchObject({ level: "warning" });
    expect(checkAddress(bare, "10.0.0.1")?.message).toMatch(/no IPv4 CIDR/);
    const withAddr = { ...lan, addresses: [{ id: "a", address: "fd00:20:0::5" }] };
    expect(checkAddress(withAddr, "fd00:20::5")?.message).toMatch(/Already/);
    expect(checkAddress(withAddr, "fd00:20::5", "a")).toBeUndefined();
  });
});

describe("checkRange / rangeSize", () => {
  it("validates order and family", () => {
    expect(checkRange(lan, "10.0.20.100", "10.0.20.200")).toBeUndefined();
    expect(checkRange(lan, "10.0.20.200", "10.0.20.100")?.level).toBe("error");
    expect(checkRange(lan, "10.0.20.1", "fd00::1")?.level).toBe("error");
    expect(checkRange(lan, "10.0.20.1", "10.0.30.9")?.level).toBe("warning");
    expect(checkRange(lan, "", "10.0.20.9")?.level).toBe("error");
  });
  it("counts both ends", () => {
    expect(rangeSize({ start: "10.0.20.100", end: "10.0.20.199" })).toBe(100n);
    expect(rangeSize({ start: "10.0.20.5", end: "10.0.20.5" })).toBe(1n);
    expect(rangeSize({ start: "10.0.20.9", end: "10.0.20.5" })).toBeUndefined();
  });
});

describe("ipv4Utilization", () => {
  it("counts distinct usable addresses, merging ranges and addresses", () => {
    const u = ipv4Utilization({
      ipv4Cidr: "10.0.20.0/24",
      addresses: [
        { id: "1", address: "10.0.20.1" },
        { id: "2", address: "10.0.20.150" }, // inside the range, counted once
        { id: "3", address: "10.0.20.1" }, // duplicate
        { id: "4", address: "10.0.30.1" }, // outside
      ],
      ranges: [{ id: "r", start: "10.0.20.100", end: "10.0.20.199", purpose: "dhcp" }],
    });
    expect(u).toMatchObject({ used: 101, usable: 254, level: "ok" });
  });
  it("skips network and broadcast; /31 and /32 use all", () => {
    expect(ipv4Utilization({ ipv4Cidr: "10.0.0.0/30" })?.usable).toBe(2);
    expect(ipv4Utilization({ ipv4Cidr: "10.0.0.0/31" })?.usable).toBe(2);
    expect(ipv4Utilization({ ipv4Cidr: "10.0.0.1/32" })?.usable).toBe(1);
    expect(
      ipv4Utilization({
        ipv4Cidr: "10.0.0.0/24",
        addresses: [{ id: "n", address: "10.0.0.0" }],
      })?.used,
    ).toBe(0);
  });
  it("levels and missing CIDR", () => {
    const full = ipv4Utilization({
      ipv4Cidr: "10.0.0.0/30",
      addresses: [
        { id: "1", address: "10.0.0.1" },
        { id: "2", address: "10.0.0.2" },
      ],
    });
    expect(full).toMatchObject({ used: 2, usable: 2, ratio: 1, level: "full" });
    expect(ipv4Utilization({})).toBeUndefined();
    expect(ipv4Utilization({ ipv6Cidr: "fd00::/64" })).toBeUndefined();
  });
});

describe("portVlanLabel", () => {
  it("shows untagged and tagged networks", () => {
    expect(portVlanLabel({}, networks)).toBe("");
    expect(portVlanLabel({ vlan: { untaggedNetworkId: "lan" } }, networks)).toBe("U lan(20)");
    expect(
      portVlanLabel(
        { vlan: { untaggedNetworkId: "lan", taggedNetworkIds: ["iot", "gone"] } },
        networks,
      ),
    ).toBe("U lan(20) · T iot(30),gone");
    expect(portVlanLabel({ vlan: { taggedNetworkIds: ["iot"] } }, networks)).toBe("T iot(30)");
  });
});

describe("misc", () => {
  it("cidrsText joins the families", () => {
    expect(cidrsText(lan)).toBe("10.0.20.0/24, fd00:20::/64");
    expect(cidrsText(iot)).toBe("");
  });
  it("nextNetworkColor avoids used presets", () => {
    const first = nextNetworkColor([]);
    expect(nextNetworkColor([{ color: first }])).not.toBe(first);
  });
});
