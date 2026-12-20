import type { Device, DeviceType } from "@netstack/format";
import { describe, expect, it } from "vitest";
import legacyGateway from "./fixtures/gateway-1.1.0.json";
import { getTemplate, instantiateTemplate, resolvePortSets, templatePortSets } from "./index";

const tpl = (id: string) => getTemplate(id) as DeviceType;

describe("templatePortSets", () => {
  it("lists template sets with default counts", () => {
    const sets = templatePortSets(tpl("generic/switch"));
    expect(sets.map((s) => [s.id, s.count, s.prompt, s.source])).toEqual([
      ["rj45", 8, true, "template"],
      ["sfp", 0, true, "template"],
    ]);
    expect(sets[0]?.groups[0]?.deviceGroupId).toBe("g-rj45");
  });

  it("is empty for fixed presets", () => {
    expect(templatePortSets(tpl("generic/internet"))).toEqual([]);
  });
});

describe("resolvePortSets for branded devices", () => {
  it("returns no sets, also when the branded template is not registered", () => {
    const d = instantiateTemplate(tpl("generic/switch"));
    d.catalogRef = { catalogId: "tp-link/tl-sg108e", version: "1.0.0" };
    expect(getTemplate("tp-link/tl-sg108e")).toBeUndefined();
    expect(resolvePortSets(d)).toEqual([]);
  });
});

describe("resolvePortSets", () => {
  it("maps by group id and reports the current count", () => {
    const d = instantiateTemplate(tpl("generic/switch"), { portCounts: { rj45: 12, sfp: 2 } });
    const sets = resolvePortSets(d);
    expect(sets.map((s) => [s.id, s.count, s.source])).toEqual([
      ["rj45", 12, "template"],
      ["sfp", 2, "template"],
    ]);
    expect(sets[0]?.groups[0]?.deviceGroupId).toBe("g-rj45");
  });

  it("falls back to index mapping for random group ids when shapes match", () => {
    const d = instantiateTemplate(tpl("generic/switch"), { portCounts: { rj45: 4, sfp: 2 } });
    d.portGroups.forEach((g, i) => {
      g.id = `rand-${i}`;
    });
    const sets = resolvePortSets(d);
    expect(sets.map((s) => s.groups[0]?.deviceGroupId)).toEqual(["rand-0", "rand-1"]);
    expect(sets.map((s) => s.count)).toEqual([4, 2]);
  });

  it("drops sets whose group shape does not match", () => {
    const d = instantiateTemplate(tpl("generic/switch"), { portCounts: { rj45: 4, sfp: 2 } });
    d.portGroups.forEach((g, i) => {
      g.id = `rand-${i}`;
    });
    const second = d.portGroups[1];
    if (second) second.shape = "round";
    expect(resolvePortSets(d).map((s) => s.id)).toEqual(["rj45"]);
  });

  it("resolves legacy catalog ids through aliases", () => {
    const d = instantiateTemplate(tpl("generic/switch"), { portCounts: { rj45: 24, sfp: 4 } });
    d.catalogRef = { catalogId: "generic/switch-24-rj45-4-sfp", version: "1.0.0" };
    expect(resolvePortSets(d).map((s) => s.id)).toEqual(["rj45", "sfp"]);
  });

  it("does not make template-backed fixed groups adjustable", () => {
    const d = instantiateTemplate(tpl("generic/router"));
    const sets = resolvePortSets(d);
    expect(sets.map((s) => s.id)).toEqual(["lan", "sfp"]);
    expect(sets.every((s) => s.source === "template")).toBe(true);
  });

  it("infers sets for devices without a catalogRef", () => {
    const d: Device = instantiateTemplate(tpl("generic/firewall"));
    delete d.catalogRef;
    const sets = resolvePortSets(d);
    expect(sets.every((s) => s.source === "inferred")).toBe(true);
    expect(sets.map((s) => [s.id, s.count, s.min, s.max, s.prompt])).toEqual([
      ["g-wan", 1, 1, 96, false],
      ["g-lan", 3, 1, 96, false],
      ["g-sfp", 2, 1, 96, false],
    ]);
    expect(sets[1]?.groups[0]?.naming).toEqual({ prefix: "eth", start: 2 });
  });

  it("skips groups that cannot be inferred (name without digits)", () => {
    const d = instantiateTemplate(tpl("generic/router"));
    delete d.catalogRef;
    expect(resolvePortSets(d).map((s) => s.id)).toEqual(["g-lan"]);
  });

  describe("legacy devices with random group ids", () => {
    const legacy = (catalogId: string, rj45: number, sfp: number): Device => {
      const d = instantiateTemplate(tpl("generic/switch"), { portCounts: { rj45, sfp } });
      const groups = d.portGroups.filter((g) => g.portIds.length > 0);
      groups.forEach((g, i) => {
        g.id = `legacy-${i}`;
      });
      d.portGroups = groups;
      d.catalogRef = { catalogId, version: "1.0.0" };
      return d;
    };

    it("switch-8-rj45 resolves rj45 and drops sfp", () => {
      const sets = resolvePortSets(legacy("generic/switch-8-rj45", 8, 0));
      expect(sets.map((s) => [s.id, s.count, s.groups[0]?.deviceGroupId])).toEqual([
        ["rj45", 8, "legacy-0"],
      ]);
    });

    it("switch-24-rj45-4-sfp resolves both sets", () => {
      const sets = resolvePortSets(legacy("generic/switch-24-rj45-4-sfp", 24, 4));
      expect(sets.map((s) => [s.id, s.count, s.groups[0]?.deviceGroupId])).toEqual([
        ["rj45", 24, "legacy-0"],
        ["sfp", 4, "legacy-1"],
      ]);
    });
  });
});

describe("gateway presets", () => {
  it("gateway exposes lan, poe and sfp sets with defaults 4/0/0", () => {
    const sets = templatePortSets(tpl("generic/gateway"));
    expect(sets.map((s) => [s.id, s.count, s.prompt])).toEqual([
      ["lan", 4, true],
      ["poe", 0, true],
      ["sfp", 0, true],
    ]);
    expect(tpl("generic/gateway").ports.some((p) => p.connector === "wireless")).toBe(false);
  });

  it("gateway with { lan: 0, poe: 8 } has 1 WAN and 8 PSE PoE ports", () => {
    const d = instantiateTemplate(tpl("generic/gateway"), { portCounts: { lan: 0, poe: 8 } });
    expect(d.ports).toHaveLength(9);
    expect(d.ports.filter((p) => p.role === "wan")).toHaveLength(1);
    const poe = d.ports.filter((p) => p.name.startsWith("PoE"));
    expect(poe).toHaveLength(8);
    expect(poe.every((p) => p.poe?.role === "pse")).toBe(true);
  });

  it("wifi gateway keeps one Wi-Fi port in g-wifi", () => {
    const d = instantiateTemplate(tpl("generic/gateway-wifi"));
    expect(d.portGroups.find((g) => g.id === "g-wifi")?.portIds).toHaveLength(1);
    expect(d.ports.filter((p) => p.connector === "wireless")).toHaveLength(1);
  });

  it("rack gateway is 1U with 1 + 8 + 2 default ports", () => {
    const t = tpl("generic/gateway-rack");
    expect(t.formFactor?.rackUnits).toBe(1);
    expect(t.ports).toHaveLength(1 + 8 + 2);
  });

  it("a device from the old gateway v1.1.0 still resolves the lan set and keeps Wi-Fi", () => {
    const d = instantiateTemplate(legacyGateway as unknown as DeviceType);
    d.catalogRef = { catalogId: "generic/gateway", version: "1.1.0" };
    expect(resolvePortSets(d).map((s) => [s.id, s.count])).toEqual([["lan", 4]]);
    expect(d.ports.some((p) => p.connector === "wireless")).toBe(true);
  });

  it("poe injector resizes to paired LAN and PoE ports", () => {
    const d = instantiateTemplate(tpl("generic/poe-injector"), { portCounts: { pairs: 4 } });
    expect(d.ports.filter((p) => p.name.startsWith("LAN")).map((p) => p.name)).toEqual([
      "LAN1",
      "LAN2",
      "LAN3",
      "LAN4",
    ]);
    const out = d.ports.filter((p) => p.name.startsWith("PoE"));
    expect(out.map((p) => p.name)).toEqual(["PoE1", "PoE2", "PoE3", "PoE4"]);
    for (const p of out) expect(p.poe).toEqual({ role: "pse", standard: "802.3at", budgetW: 30 });
    for (const p of d.ports.filter((x) => x.name.startsWith("LAN"))) expect(p.poe).toBeUndefined();
    expect(
      templatePortSets(tpl("generic/poe-injector")).map((s) => [s.id, s.count, s.prompt]),
    ).toEqual([["pairs", 1, false]]);
  });
});
