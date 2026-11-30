import { readFileSync } from "node:fs";
import { parseDocument } from "@netstack/format";
import { describe, expect, it } from "vitest";
import { buildTables, viewRows } from "./model";

const campus = () => {
  const url = import.meta.resolve("@netstack/format/examples/campus.netstack.json");
  const result = parseDocument(readFileSync(new URL(url), "utf8"));
  if (!result.doc) throw new Error("campus example is invalid");
  return result.doc;
};

describe("campus example tables", () => {
  it("builds, sorts and filters the large tables quickly", () => {
    const doc = campus();
    let t0 = performance.now();
    const tables = buildTables(doc);
    const build = performance.now() - t0;
    const ports = tables.find((t) => t.id === "ports");
    const cables = tables.find((t) => t.id === "cables");
    if (!ports || !cables) throw new Error("tables missing");
    expect(ports.rows.length).toBe(doc.devices.reduce((n, d) => n + d.ports.length, 0));
    expect(cables.rows.length).toBe(doc.links.length);

    t0 = performance.now();
    const sorted = viewRows(ports, "", { columnId: "device", direction: "asc" });
    const sort = performance.now() - t0;
    expect(sorted).toHaveLength(ports.rows.length);

    t0 = performance.now();
    viewRows(ports, "gi1/0", null);
    const filter = performance.now() - t0;
    console.info(
      `campus: ${doc.devices.length} devices, ${ports.rows.length} ports; build ${build.toFixed(0)} ms, sort ${sort.toFixed(0)} ms, filter ${filter.toFixed(0)} ms`,
    );
    expect(build + sort + filter).toBeLessThan(3000);
  });
});
