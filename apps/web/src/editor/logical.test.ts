import { describe, expect, it } from "vitest";
import { buildLogicalLink, type LogicalFormValues, showsMembers, showsProtocol } from "./logical";

const base: LogicalFormValues = {
  kind: "vpn",
  protocol: "",
  label: "",
  interfaceA: "",
  interfaceB: "",
  memberLinkIds: [],
};

describe("buildLogicalLink", () => {
  it("omits empty optional fields", () => {
    expect(buildLogicalLink("a", "b", base)).toEqual({
      kind: "vpn",
      endpoints: [{ deviceId: "a" }, { deviceId: "b" }],
    });
  });
  it("stores protocol (vpn, tunnel), label and interface names", () => {
    expect(
      buildLogicalLink("a", "b", {
        ...base,
        protocol: " wireguard ",
        label: " WG ",
        interfaceA: "wg0",
        interfaceB: " wg1",
      }),
    ).toEqual({
      kind: "vpn",
      label: "WG",
      properties: { protocol: "wireguard" },
      endpoints: [
        { deviceId: "a", interfaceName: "wg0" },
        { deviceId: "b", interfaceName: "wg1" },
      ],
    });
  });
  it("ignores protocol for other kinds and members for non-lag kinds", () => {
    const out = buildLogicalLink("a", "b", {
      ...base,
      kind: "ha",
      protocol: "ipsec",
      memberLinkIds: ["l1"],
    });
    expect(out).not.toHaveProperty("properties");
    expect(out).not.toHaveProperty("memberLinkIds");
  });
  it("keeps member links for lag and stack, none chosen omits the key", () => {
    expect(
      buildLogicalLink("a", "b", { ...base, kind: "lag", memberLinkIds: ["l1", "l2"] })
        .memberLinkIds,
    ).toEqual(["l1", "l2"]);
    expect(buildLogicalLink("a", "b", { ...base, kind: "stack" })).not.toHaveProperty(
      "memberLinkIds",
    );
  });
  it("kind predicates", () => {
    expect([showsProtocol("vpn"), showsProtocol("tunnel"), showsProtocol("lag")]).toEqual([
      true,
      true,
      false,
    ]);
    expect([showsMembers("lag"), showsMembers("stack"), showsMembers("vpn")]).toEqual([
      true,
      true,
      false,
    ]);
  });
});
