import type { NetstackDocument } from "@netstack/format";
import { download, slugify } from "@/editor/export";
import { toCsv } from "./csv";
import { buildTables, type Column, type TableRow } from "./model";

/** Offers `csv` as `<slug(document name)>-<tab>.csv`. */
export function downloadCsv(csv: string, documentName: string, tab: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    download(url, `${slugify(documentName)}-${tab}.csv`);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Exports the rows of one tab as shown (current sort and filter order). */
export function exportTableCsv(
  columns: readonly Column[],
  rows: readonly TableRow[],
  documentName: string,
  tab: string,
): void {
  downloadCsv(toCsv(columns, rows), documentName, tab);
}

/** Cable schedule of the whole document (all cables, document order). */
export function exportCableSchedule(doc: NetstackDocument): void {
  const cables = buildTables(doc).find((t) => t.id === "cables");
  if (!cables) return;
  exportTableCsv(cables.columns, cables.rows, doc.document.name, "cables");
}
