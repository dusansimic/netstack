import type { Device, Link, Network } from "@netstack/format";
import { describe, expect, it } from "vitest";
import { networkColors, TRUNK_CABLE_COLOR, vlanCableStyle, vlanCableStyles } from "./cable-style";

const nets: Network[] = [
  { id: "lan", name: "lan", color: "#112233" },
  { id: "iot", name: "iot" },
];
const colors = networkColors(nets);

describe("networkColors", () => {
  it("uses the network color, else a preset by position", () => {
    expect(colors.get("lan")).toBe("#112233");
    expect(colors.get("iot")).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("vlanCableStyle", () => {
  it("same untagged network at both ends: the network color", () => {
    const p = { vlan: { untaggedNetworkId: "lan" } };
    expect(vlanCableStyle(p, p, colors)).toEqual({
      kind: "access",
      color: "#112233",
      networkId: "lan",
    });
  });
  it("tagged VLANs on either end: neutral dashed trunk, even with matching untagged", () => {
    const trunk = { vlan: { untaggedNetworkId: "lan", taggedNetworkIds: ["iot"] } };
    const access = { vlan: { untaggedNetworkId: "lan" } };
    for (const [a, b] of [
      [trunk, access],
      [access, trunk],
      [trunk, trunk],
    ] as const) {
      expect(vlanCableStyle(a, b, colors)).toMatchObject({
        kind: "trunk",
        color: TRUNK_CABLE_COLOR,
        dash: expect.any(String),
      });
    }
  });
  it("keeps the medium color otherwise", () => {
    const lan = { vlan: { untaggedNetworkId: "lan" } };
    const iot = { vlan: { untaggedNetworkId: "iot" } };
    expect(vlanCableStyle(lan, iot, colors)).toBeUndefined();
    expect(vlanCableStyle(lan, {}, colors)).toBeUndefined();
    expect(vlanCableStyle({}, {}, colors)).toBeUndefined();
    expect(vlanCableStyle(undefined, undefined, colors)).toBeUndefined();
    expect(
      vlanCableStyle(
        { vlan: { untaggedNetworkId: "gone" } },
        { vlan: { untaggedNetworkId: "gone" } },
        colors,
      ),
    ).toBeUndefined();
  });
});

describe("vlanCableStyles", () => {
  it("maps link ids to styles", () => {
    const dev = (id: string, vlan?: object): Device =>
      ({
        id,
        name: id,
        category: "switch-l2",
        ports: [{ id: `${id}-p`, name: "1", connector: "rj45", ...(vlan ? { vlan } : {}) }],
        portGroups: [],
      }) as unknown as Device;
    const devices = [
      dev("a", { untaggedNetworkId: "lan" }),
      dev("b", { untaggedNetworkId: "lan" }),
      dev("c"),
    ];
    const links: Link[] = [
      { id: "ab", a: { deviceId: "a", portId: "a-p" }, b: { deviceId: "b", portId: "b-p" } },
      { id: "ac", a: { deviceId: "a", portId: "a-p" }, b: { deviceId: "c", portId: "c-p" } },
    ];
    const styles = vlanCableStyles({ devices, links, networks: nets });
    expect([...styles.keys()]).toEqual(["ab"]);
    expect(styles.get("ab")?.color).toBe("#112233");
  });
});
