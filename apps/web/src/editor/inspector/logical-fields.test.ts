import type { LogicalLink } from "@netstack/format";
import { describe, expect, it } from "vitest";
import {
  interfacePatch,
  kindPatch,
  labelPatch,
  networkPatch,
  protocolPatch,
  toggleMemberPatch,
} from "./logical-fields";

const link = (extra: Partial<LogicalLink> = {}): LogicalLink => ({
  id: "ll",
  kind: "vpn",
  endpoints: [{ deviceId: "a", interfaceName: "wg0" }, { deviceId: "b" }],
  ...extra,
});

describe("logical-fields", () => {
  it("kind and label", () => {
    expect(kindPatch(link(), "vpn")).toBeNull();
    expect(kindPatch(link(), "lag")).toEqual({ kind: "lag" });
    expect(labelPatch(link(), " x ")).toEqual({ label: "x" });
    expect(labelPatch(link({ label: "x" }), "")).toEqual({ label: undefined });
    expect(labelPatch(link({ label: "x" }), "x")).toBeNull();
  });
  it("protocol keeps other properties and drops empty properties", () => {
    expect(protocolPatch(link(), "wireguard")).toEqual({ properties: { protocol: "wireguard" } });
    expect(protocolPatch(link({ properties: { protocol: "ipsec", mtu: "1400" } }), "gre")).toEqual({
      properties: { mtu: "1400", protocol: "gre" },
    });
    expect(protocolPatch(link({ properties: { protocol: "ipsec" } }), "")).toEqual({
      properties: undefined,
    });
    expect(protocolPatch(link({ properties: { protocol: "ipsec" } }), "ipsec")).toBeNull();
  });
  it("network", () => {
    expect(networkPatch(link(), "none")).toBeNull();
    expect(networkPatch(link(), "n1")).toEqual({ networkId: "n1" });
    expect(networkPatch(link({ networkId: "n1" }), "none")).toEqual({ networkId: undefined });
  });
  it("interface names per endpoint", () => {
    expect(interfacePatch(link(), 1, "wg1")?.endpoints?.[1]).toEqual({
      deviceId: "b",
      interfaceName: "wg1",
    });
    expect(interfacePatch(link(), 0, "")?.endpoints?.[0]).toEqual({ deviceId: "a" });
    expect(interfacePatch(link(), 0, "wg0")).toBeNull();
    expect(interfacePatch(link(), 5, "x")).toBeNull();
  });
  it("members", () => {
    expect(toggleMemberPatch(link(), "l1", true)).toEqual({ memberLinkIds: ["l1"] });
    expect(toggleMemberPatch(link({ memberLinkIds: ["l1"] }), "l2", true)).toEqual({
      memberLinkIds: ["l1", "l2"],
    });
    expect(toggleMemberPatch(link({ memberLinkIds: ["l1"] }), "l1", false)).toEqual({
      memberLinkIds: undefined,
    });
  });
});
