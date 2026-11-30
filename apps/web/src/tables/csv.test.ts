import { describe, expect, it } from "vitest";
import { csvCell, csvField, guardFormula, toCsv } from "./csv";
import type { Column, TableRow } from "./model";

const col = (id: string, header = id): Column => ({
  id,
  header,
  value: (r) => r.cells[id],
  text: (r) => String(r.cells[id] ?? ""),
});
const row = (cells: TableRow["cells"]): TableRow => ({ key: "k", entity: {}, cells });

describe("csvField", () => {
  it("leaves plain text alone", () => {
    expect(csvField("abc def")).toBe("abc def");
  });
  it("quotes commas, quotes and line breaks and doubles embedded quotes", () => {
    expect(csvField("a,b")).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField("a\nb")).toBe('"a\nb"');
    expect(csvField("a\rb")).toBe('"a\rb"');
  });
});

describe("guardFormula", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])("prefixes %j", (text) => {
    expect(guardFormula(text)).toBe(`'${text}`);
  });
  it("leaves other text alone", () => {
    expect(guardFormula("a=b")).toBe("a=b");
    expect(guardFormula("")).toBe("");
  });
});

describe("csvCell", () => {
  it("writes numbers raw, including negatives", () => {
    expect(csvCell(-5, "-5")).toBe("-5");
    expect(csvCell(2.5, "2.5")).toBe("2.5");
  });
  it("guards text, then quotes it when needed", () => {
    expect(csvCell("=cmd", "=cmd")).toBe("'=cmd");
    expect(csvCell("-a,b", "-a,b")).toBe(`"'-a,b"`);
  });
});

describe("toCsv", () => {
  const columns = [col("a", "A device"), col("n", "Length (m)")];

  it("starts with a BOM, uses CRLF and ends with a line break", () => {
    const csv = toCsv(columns, [row({ a: "sw1", n: 3 }), row({ a: "sw2" })]);
    expect(csv).toBe("﻿A device,Length (m)\r\nsw1,3\r\nsw2,\r\n");
  });
  it("writes only the header for no rows", () => {
    expect(toCsv(columns, [])).toBe("﻿A device,Length (m)\r\n");
  });
  it("escapes values with separators", () => {
    expect(toCsv(columns, [row({ a: 'x,"y"', n: 1 })])).toBe(
      '﻿A device,Length (m)\r\n"x,""y""",1\r\n',
    );
  });
});
