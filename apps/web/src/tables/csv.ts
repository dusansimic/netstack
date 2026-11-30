import type { Cell, Column, TableRow } from "./model";

const BOM = "﻿";

/** Text cells that a spreadsheet would run as a formula get a leading apostrophe. */
export function guardFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** RFC 4180 field: quoted when it holds a quote, comma, CR or LF; quotes doubled. */
export function csvField(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Numbers are written raw; text is guarded against formula injection. */
export function csvCell(value: Cell, text: string): string {
  if (typeof value === "number") return csvField(String(value));
  return csvField(guardFormula(text));
}

/**
 * RFC 4180 CSV (comma separated, CRLF line ends, header row first) with a UTF-8 byte order mark
 * so Excel detects the encoding.
 */
export function toCsv(columns: readonly Column[], rows: readonly TableRow[]): string {
  const lines = [columns.map((c) => csvField(guardFormula(c.header))).join(",")];
  for (const row of rows) {
    lines.push(columns.map((c) => csvCell(c.value(row), c.text(row))).join(","));
  }
  return `${BOM}${lines.join("\r\n")}\r\n`;
}
