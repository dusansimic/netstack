import { describe, expect, it } from "vitest";
import { MIGRATIONS, type MigrationStep, migrate } from "./index";

const step09: MigrationStep = {
  from: "0.9",
  to: "1.0.0",
  up(doc) {
    const { machines, ...rest } = doc as { machines?: unknown[] };
    return { ...rest, devices: machines ?? [] };
  },
};

describe("migrate", () => {
  it("upgrades 1.0.x documents to 1.3.0 without touching content", () => {
    expect(MIGRATIONS.map((s) => `${s.from} -> ${s.to}`)).toEqual([
      "1.0 -> 1.1.0",
      "1.1 -> 1.2.0",
      "1.2 -> 1.3.0",
    ]);
    const doc = { formatVersion: "1.0.3", devices: [] };
    expect(migrate(doc)).toEqual({
      doc: { formatVersion: "1.3.0", devices: [] },
      applied: ["1.0.3 -> 1.1.0", "1.1.0 -> 1.2.0", "1.2.0 -> 1.3.0"],
    });
    expect(doc.formatVersion).toBe("1.0.3");
  });

  it("upgrades 1.1.x documents to 1.3.0", () => {
    expect(migrate({ formatVersion: "1.1.0", devices: [] })).toEqual({
      doc: { formatVersion: "1.3.0", devices: [] },
      applied: ["1.1.0 -> 1.2.0", "1.2.0 -> 1.3.0"],
    });
  });

  it("upgrades 1.2.x documents to 1.3.0", () => {
    expect(migrate({ formatVersion: "1.2.0", devices: [] })).toEqual({
      doc: { formatVersion: "1.3.0", devices: [] },
      applied: ["1.2.0 -> 1.3.0"],
    });
  });

  it("leaves 1.3.x documents alone", () => {
    const doc = { formatVersion: "1.3.0", devices: [] };
    expect(migrate(doc)).toEqual({ doc, applied: [] });
  });

  it("passes through non-objects and unversioned docs", () => {
    expect(migrate(42, [step09])).toEqual({ doc: 42, applied: [] });
    expect(migrate(null, [step09])).toEqual({ doc: null, applied: [] });
    expect(migrate({ a: 1 }, [step09])).toEqual({ doc: { a: 1 }, applied: [] });
  });

  it("applies a matching step and sets formatVersion", () => {
    const input = { formatVersion: "0.9.2", machines: [{ id: "a" }] };
    const out = migrate(input, [step09]);
    expect(out.applied).toEqual(["0.9.2 -> 1.0.0"]);
    expect(out.doc).toEqual({ formatVersion: "1.0.0", devices: [{ id: "a" }] });
  });

  it("does not mutate its input", () => {
    const input = { formatVersion: "0.9.0", machines: [{ id: "a" }] };
    const snapshot = structuredClone(input);
    migrate(input, [
      {
        ...step09,
        up: (d) => {
          (d.machines as unknown[]).push(1);
          return d;
        },
      },
    ]);
    expect(input).toEqual(snapshot);
  });

  it("chains steps in order", () => {
    const registry: MigrationStep[] = [
      { from: "0.8", to: "0.9.0", up: (d) => ({ ...d, a: true }) },
      step09,
      { from: "1.0", to: "1.1.0", up: (d) => ({ ...d, b: true }) },
    ];
    const out = migrate({ formatVersion: "0.8.1" }, registry);
    expect(out.applied).toEqual(["0.8.1 -> 0.9.0", "0.9.0 -> 1.0.0", "1.0.0 -> 1.1.0"]);
    expect(out.doc).toEqual({ formatVersion: "1.1.0", a: true, devices: [], b: true });
  });

  it("supports major-only from and stops when nothing matches", () => {
    const out = migrate({ formatVersion: "0.3.0" }, [{ from: "0", to: "1.0.0", up: (d) => d }]);
    expect(out.applied).toEqual(["0.3.0 -> 1.0.0"]);
    expect(migrate({ formatVersion: "2.0.0" }, [step09]).applied).toEqual([]);
  });

  it("refuses non-advancing steps", () => {
    expect(() =>
      migrate({ formatVersion: "1.0.0" }, [{ from: "1.0", to: "1.0.1", up: (d) => d }]),
    ).toThrow();
  });
});
