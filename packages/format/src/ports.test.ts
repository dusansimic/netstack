import { describe, expect, it } from "vitest";
import type { Device, GroupResize, Port, PortGroup, PortPrototype } from "./index";
import {
  createDocument,
  createLink,
  groupSpan,
  INFERRED_MAX_PORTS,
  inferGroupResize,
  layoutPortGroup,
  portsInUse,
  resizePortGroups,
} from "./index";

const proto: PortPrototype = {
  connector: "rj45",
  medium: "copper",
  speedsMbps: [1000],
  role: "access",
};

function seq() {
  let i = 0;
  return () => `n${++i}`;
}

function mkPorts(prefix: string, idPrefix: string, count: number, start = 1): Port[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${idPrefix}${i + 1}`,
    name: `${prefix}${start + i}`,
    ...proto,
  }));
}

function group(over: Partial<PortGroup> & Pick<PortGroup, "id">, ids: string[]): PortGroup {
  return {
    face: "front",
    origin: { col: 0, row: 0 },
    rows: 1,
    portIds: ids,
    ...over,
  };
}

/** 8 RJ45 (g-rj45) at col 0 and 2 SFP+ (g-sfp) at col 9 on the front, 1 console on the rear. */
function sw(): Pick<Device, "ports" | "portGroups"> {
  const rj = mkPorts("", "p", 8);
  const sfp = mkPorts("SFP+", "s", 2);
  const con = mkPorts("C", "c", 1);
  return {
    ports: [...rj, ...sfp, ...con],
    portGroups: [
      group({ id: "g-rj45" }, ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"]),
      group({ id: "g-sfp", origin: { col: 9, row: 0 } }, ["s1", "s2"]),
      group({ id: "g-con", face: "rear", origin: { col: 9, row: 0 } }, ["c1"]),
    ],
  };
}

const rjResize = (count: number, extra: Partial<GroupResize> = {}): GroupResize => ({
  groupId: "g-rj45",
  count,
  port: proto,
  naming: { prefix: "", start: 1 },
  ...extra,
});

function ok(r: ReturnType<typeof resizePortGroups>) {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r;
}

const colOf = (portGroups: PortGroup[], id: string) =>
  portGroups.find((g) => g.id === id)?.origin.col;

describe("groupSpan", () => {
  it("is 0 for empty groups", () => {
    expect(groupSpan({ rows: 1, portIds: [] })).toBe(0);
  });
  it("matches known preset spans", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
    expect(groupSpan({ rows: 1, portIds: ids(8) })).toBe(9);
    expect(groupSpan({ rows: 2, gapEvery: 6, portIds: ids(24) })).toBe(14);
    expect(groupSpan({ rows: 2, gapEvery: 6, portIds: ids(48) })).toBe(27);
  });
  it("agrees with layoutPortGroup", () => {
    for (const [n, rows, gapEvery] of [
      [1, 1, undefined],
      [7, 2, 3],
      [24, 2, 6],
      [13, 3, 2],
      [16, 1, 8],
    ] as const) {
      const g = {
        origin: { col: 0, row: 0 },
        rows,
        gapEvery,
        portIds: Array.from({ length: n }, (_, i) => `p${i}`),
      };
      const maxX = Math.max(...layoutPortGroup(g).map((s) => s.x));
      expect(groupSpan(g)).toBe(Math.ceil(maxX + 1) + 1);
    }
  });
});

describe("resizePortGroups", () => {
  it("is a no-op at the same count", () => {
    const d = sw();
    const r = ok(resizePortGroups(d, [rjResize(8)], seq()));
    expect(r.ports).toEqual(d.ports);
    expect(r.portGroups).toEqual(d.portGroups);
    expect(r.addedPortIds).toEqual([]);
    expect(r.removedPortIds).toEqual([]);
  });

  it("grows with fresh ids, continued names and the prototype", () => {
    const d = sw();
    const r = ok(resizePortGroups(d, [rjResize(10)], seq()));
    expect(r.addedPortIds).toEqual(["n1", "n2"]);
    const g = r.portGroups.find((x) => x.id === "g-rj45");
    expect(g?.portIds.slice(-2)).toEqual(["n1", "n2"]);
    const added = r.ports.filter((p) => r.addedPortIds.includes(p.id));
    expect(added.map((p) => p.name)).toEqual(["9", "10"]);
    expect(added[0]).toMatchObject(proto);
    expect(added[0]).not.toBe(added[1]);
  });

  it("inserts new ports right after the group's last port", () => {
    const r = ok(resizePortGroups(sw(), [rjResize(9)], seq()));
    const ids = r.ports.map((p) => p.id);
    expect(ids.indexOf("n1")).toBe(ids.indexOf("p8") + 1);
    expect(ids.indexOf("s1")).toBe(ids.indexOf("n1") + 1);
  });

  it("appends at the end when the group was empty", () => {
    const d = sw();
    const r = ok(
      resizePortGroups(
        d,
        [{ groupId: "g-sfp", count: 0, port: proto, naming: { prefix: "SFP+", start: 1 } }],
        seq(),
      ),
    );
    const r2 = ok(
      resizePortGroups(
        { ports: r.ports, portGroups: r.portGroups },
        [{ groupId: "g-sfp", count: 1, port: proto, naming: { prefix: "SFP+", start: 1 } }],
        seq(),
      ),
    );
    expect(r2.ports.at(-1)?.id).toBe("n1");
    expect(r2.ports.at(-1)?.name).toBe("SFP+1");
  });

  it("shrinks from the end of the group", () => {
    const r = ok(resizePortGroups(sw(), [rjResize(5)], seq()));
    expect(r.removedPortIds).toEqual(["p6", "p7", "p8"]);
    expect(r.ports.map((p) => p.id)).not.toContain("p8");
    expect(r.portGroups.find((x) => x.id === "g-rj45")?.portIds).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
      "p5",
    ]);
  });

  it("skips names already used on the device", () => {
    const d = sw();
    d.ports.push({ id: "x", name: "9", connector: "usb-a" });
    const r = ok(resizePortGroups(d, [rjResize(10)], seq()));
    const added = r.ports.filter((p) => r.addedPortIds.includes(p.id));
    expect(added.map((p) => p.name)).toEqual(["10", "11"]);
  });

  it("applies the layout breakpoint with the largest minCount", () => {
    const layout = [
      { minCount: 0, rows: 1 },
      { minCount: 13, rows: 2, gapEvery: 6 },
    ];
    const up = ok(resizePortGroups(sw(), [rjResize(24, { layout })], seq()));
    const g = up.portGroups.find((x) => x.id === "g-rj45");
    expect(g).toMatchObject({ rows: 2, gapEvery: 6 });
    const down = ok(
      resizePortGroups(
        { ports: up.ports, portGroups: up.portGroups },
        [rjResize(8, { layout })],
        seq(),
      ),
    );
    const g2 = down.portGroups.find((x) => x.id === "g-rj45");
    expect(g2?.rows).toBe(1);
    expect(g2).not.toHaveProperty("gapEvery");
  });

  it("leaves layout alone without breakpoints", () => {
    const d = sw();
    d.portGroups[0] = { ...d.portGroups[0], rows: 2, gapEvery: 4 } as PortGroup;
    const r = ok(resizePortGroups(d, [rjResize(4)], seq()));
    expect(r.portGroups[0]).toMatchObject({ rows: 2, gapEvery: 4 });
  });

  describe("reflow", () => {
    it("shifts later groups on growth", () => {
      const r = ok(resizePortGroups(sw(), [rjResize(12)], seq()));
      expect(colOf(r.portGroups, "g-sfp")).toBe(13);
    });
    it("shifts later groups on shrink", () => {
      const r = ok(resizePortGroups(sw(), [rjResize(4)], seq()));
      expect(colOf(r.portGroups, "g-sfp")).toBe(5);
    });
    it("handles 0 -> n and n -> 0", () => {
      const d = sw();
      d.ports = d.ports.filter((p) => !p.id.startsWith("p"));
      d.portGroups[0] = { ...d.portGroups[0], portIds: [] } as PortGroup;
      d.portGroups[1] = { ...d.portGroups[1], origin: { col: 0, row: 0 } } as PortGroup;
      const grown = ok(resizePortGroups(d, [rjResize(3)], seq()));
      expect(colOf(grown.portGroups, "g-sfp")).toBe(4);
      const gone = ok(
        resizePortGroups(
          { ports: grown.ports, portGroups: grown.portGroups },
          [rjResize(0)],
          seq(),
        ),
      );
      expect(colOf(gone.portGroups, "g-sfp")).toBe(0);
    });
    it("also reflows when the layout breakpoint changes the span", () => {
      const layout = [
        { minCount: 0, rows: 1 },
        { minCount: 9, rows: 2 },
      ];
      const r = ok(resizePortGroups(sw(), [rjResize(16, { layout })], seq()));
      expect(colOf(r.portGroups, "g-sfp")).toBe(9);
      const r2 = ok(resizePortGroups(sw(), [rjResize(24, { layout })], seq()));
      expect(colOf(r2.portGroups, "g-sfp")).toBe(13);
    });
    it("leaves the other face untouched", () => {
      const r = ok(resizePortGroups(sw(), [rjResize(12)], seq()));
      expect(colOf(r.portGroups, "g-con")).toBe(9);
    });
    it("leaves groups on non-overlapping rows untouched", () => {
      const d = sw();
      d.portGroups[1] = { ...d.portGroups[1], origin: { col: 9, row: 1 } } as PortGroup;
      const r = ok(resizePortGroups(d, [rjResize(12)], seq()));
      expect(colOf(r.portGroups, "g-sfp")).toBe(9);
    });
    it("shifts groups overlapping only the new row range", () => {
      const d = sw();
      d.portGroups[1] = { ...d.portGroups[1], origin: { col: 9, row: 1 } } as PortGroup;
      const layout = [
        { minCount: 0, rows: 1 },
        { minCount: 9, rows: 2 },
      ];
      const r = ok(resizePortGroups(d, [rjResize(16, { layout })], seq()));
      expect(colOf(r.portGroups, "g-sfp")).toBe(9);
    });
    it("does not move groups left of the resized group", () => {
      const d = sw();
      d.portGroups[0] = { ...d.portGroups[0], origin: { col: 3, row: 0 } } as PortGroup;
      d.portGroups[1] = { ...d.portGroups[1], origin: { col: 0, row: 0 } } as PortGroup;
      const r = ok(resizePortGroups(d, [rjResize(12)], seq()));
      expect(colOf(r.portGroups, "g-sfp")).toBe(0);
    });
  });

  it("rejects shrinking over ports in use and changes nothing", () => {
    const d = sw();
    const before = structuredClone(d);
    const r = resizePortGroups(d, [rjResize(4)], seq(), new Set(["p7"]));
    expect(r).toEqual({ ok: false, error: "ports-in-use", portIds: ["p7"] });
    expect(d).toEqual(before);
  });

  it("allows shrinking when only kept ports are in use", () => {
    const r = resizePortGroups(sw(), [rjResize(4)], seq(), new Set(["p1", "p4"]));
    expect(r.ok).toBe(true);
  });

  it("reports unknown groups", () => {
    expect(resizePortGroups(sw(), [rjResize(3, { groupId: "nope" })], seq())).toEqual({
      ok: false,
      error: "unknown-group",
    });
  });

  it("does not mutate the input on success", () => {
    const d = sw();
    const before = structuredClone(d);
    ok(
      resizePortGroups(
        d,
        [rjResize(20, { layout: [{ minCount: 0, rows: 2, gapEvery: 6 }] })],
        seq(),
      ),
    );
    expect(d).toEqual(before);
  });

  it("resizes several groups in order", () => {
    const r = ok(
      resizePortGroups(
        sw(),
        [
          rjResize(10),
          { groupId: "g-sfp", count: 4, port: proto, naming: { prefix: "SFP+", start: 1 } },
        ],
        seq(),
      ),
    );
    expect(colOf(r.portGroups, "g-sfp")).toBe(11);
    expect(r.portGroups.find((g) => g.id === "g-sfp")?.portIds).toHaveLength(4);
  });
});

describe("inferGroupResize", () => {
  const dev = (names: string[], extra: Partial<Port> = {}) => {
    const ports: Port[] = names.map((name, i) => ({
      id: `p${i}`,
      name,
      connector: "rj45",
      ...extra,
    }));
    return {
      ports,
      portGroups: [
        group(
          { id: "g" },
          ports.map((p) => p.id),
        ),
      ],
    };
  };

  it("infers eth1 -> eth2", () => {
    const r = inferGroupResize(dev(["eth0", "eth1"]), "g");
    expect(r?.naming).toEqual({ prefix: "eth", start: 0 });
    const grown = ok(
      resizePortGroups(
        dev(["eth0", "eth1"]),
        [{ ...(r as object), count: 3 } as GroupResize],
        seq(),
      ),
    );
    expect(grown.ports.at(-1)?.name).toBe("eth2");
  });
  it("infers SFP+2 -> SFP+3", () => {
    const r = inferGroupResize(dev(["SFP+1", "SFP+2"]), "g");
    expect(r?.naming).toEqual({ prefix: "SFP+", start: 1 });
  });
  it("floors start at 0", () => {
    expect(inferGroupResize(dev(["1", "1"]), "g")?.naming.start).toBe(0);
  });
  it("returns null for names without trailing digits", () => {
    expect(inferGroupResize(dev(["WAN"]), "g")).toBeNull();
  });
  it("returns null for empty or unknown groups", () => {
    const d = dev(["eth1"]);
    d.portGroups[0] = group({ id: "g" }, []);
    expect(inferGroupResize(d, "g")).toBeNull();
    expect(inferGroupResize(d, "zzz")).toBeNull();
  });
  it("strips per-port fields from the prototype", () => {
    const d = dev(["eth1"], {
      label: "uplink",
      description: "d",
      medium: "copper",
      speedsMbps: [1000],
      role: "access",
      enabled: false,
      vlan: { mode: "access", accessVlanId: 10 } as Port["vlan"],
      extensions: { "org.example": 1 } as Port["extensions"],
    });
    const r = inferGroupResize(d, "g");
    expect(r?.port).toEqual({
      connector: "rj45",
      medium: "copper",
      speedsMbps: [1000],
      role: "access",
    });
  });
  it("exports the inferred maximum", () => {
    expect(INFERRED_MAX_PORTS).toBe(96);
  });
});

describe("portsInUse", () => {
  it("collects link, logical endpoint and parent ports of the device only", () => {
    const doc = createDocument("t");
    doc.devices.push(
      { id: "d1", name: "a", category: "switch-l2", ports: [], portGroups: [] },
      { id: "d2", name: "b", category: "switch-l2", ports: [], portGroups: [] },
    );
    doc.devices[0]?.ports.push(
      { id: "p1", name: "1", connector: "rj45" },
      { id: "p2", name: "2", connector: "rj45" },
      { id: "p3", name: "3", connector: "rj45" },
      { id: "p3a", name: "3a", connector: "rj45", parentPortId: "p3" },
      { id: "p4", name: "4", connector: "rj45" },
    );
    doc.links.push(
      createLink({ a: { deviceId: "d1", portId: "p1" }, b: { deviceId: "d2", portId: "q1" } }),
      createLink({ a: { deviceId: "d2", portId: "q2" }, b: { deviceId: "d1", portId: "p2" } }),
    );
    doc.logicalLinks.push({
      id: "l1",
      kind: "vpn",
      endpoints: [
        { deviceId: "d1", portId: "p4" },
        { deviceId: "d2", portId: "q3" },
        { deviceId: "d1", interfaceName: "wg0" },
      ],
    });
    expect([...portsInUse(doc, "d1")].sort()).toEqual(["p1", "p2", "p3", "p4"]);
    expect([...portsInUse(doc, "d2")].sort()).toEqual(["q1", "q2", "q3"]);
    expect(portsInUse(doc, "missing").size).toBe(0);
  });
});
