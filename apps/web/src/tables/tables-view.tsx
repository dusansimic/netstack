import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, Crosshair, Download } from "lucide-react";
import { useMemo, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { editorStore, type Selection, useEditorStore } from "@/store";
import { exportTableCsv } from "./export";
import { buildTables, nextSort, type TableRow as Row, type RowEntity, viewRows } from "./model";
import { useTablesView } from "./view-state";

const ROW_HEIGHT = 32;
const ACTION_WIDTH = 44;

const fullSelection = (e: RowEntity): Selection => ({
  deviceIds: e.deviceIds ?? [],
  linkIds: e.linkIds ?? [],
  logicalLinkIds: e.logicalLinkIds ?? [],
  groupIds: e.groupIds ?? [],
});

function isSelected(row: Row, selection: Selection): boolean {
  const e = row.entity;
  return (
    (e.deviceIds?.some((id) => selection.deviceIds.includes(id)) ?? false) ||
    (e.linkIds?.some((id) => selection.linkIds.includes(id)) ?? false) ||
    (e.logicalLinkIds?.some((id) => selection.logicalLinkIds.includes(id)) ?? false) ||
    (e.groupIds?.some((id) => selection.groupIds.includes(id)) ?? false)
  );
}

/** Rows of networks and unassigned addresses stand for no canvas entity: they open the Networks manager. */
const networkOnly = (row: Row) =>
  (row.entity.networkIds?.length ?? 0) > 0 &&
  !row.entity.deviceIds?.length &&
  !row.entity.linkIds?.length &&
  !row.entity.logicalLinkIds?.length &&
  !row.entity.groupIds?.length;

function selectRow(row: Row) {
  const state = editorStore.getState();
  if (networkOnly(row)) {
    state.openNetworks(row.entity.networkIds?.[0] ?? null);
    return;
  }
  state.select(fullSelection(row.entity));
}

/** Selects the row's entity, goes back to the canvas and centers on it. */
function showOnCanvas(row: Row) {
  const state = editorStore.getState();
  if (networkOnly(row)) {
    state.openNetworks(row.entity.networkIds?.[0] ?? null);
    return;
  }
  const selection = fullSelection(row.entity);
  state.select(selection);
  state.setMainView("canvas");
  state.focusEntities(selection);
}

/** Tabbed tables (devices, cables, ports, networks, IP addresses) of the open document; rows are virtualized. */
export function TablesView() {
  const doc = useEditorStore((s) => s.doc);
  const tab = useEditorStore((s) => s.ui.tablesTab);
  const selection = useEditorStore((s) => s.ui.selection);
  const tables = useMemo(() => buildTables(doc), [doc]);
  const table = tables.find((t) => t.id === tab) ?? tables[0];
  const query = useTablesView((s) => (table ? (s.filters[table.id] ?? "") : ""));
  const sort = useTablesView((s) => (table ? (s.sorts[table.id] ?? null) : null));
  const scrollRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => (table ? viewRows(table, query, sort) : []), [table, query, sort]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  if (!table) return null;
  const items = virtualizer.getVirtualItems();
  const padTop = items.length > 0 ? (items[0]?.start ?? 0) : 0;
  const padBottom = items.length > 0 ? virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0) : 0;
  const totalWidth = table.columns.reduce((n, c) => n + (c.width ?? 120), ACTION_WIDTH);
  const filtered = rows.length !== table.rows.length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background" data-testid="tables-view">
      <div className="flex shrink-0 items-center gap-3 border-b px-3 py-2">
        <Tabs value={table.id} onValueChange={(v) => editorStore.getState().setTablesTab(v)}>
          <TabsList>
            {tables.map((t) => (
              <TabsTrigger key={t.id} value={t.id} data-testid={`tables-tab-${t.id}`}>
                {t.label}
                <span className="text-xs text-muted-foreground">{t.rows.length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Input
          className="h-8 w-64"
          placeholder={`Filter ${table.label.toLowerCase()}…`}
          aria-label={`Filter ${table.label}`}
          data-testid="tables-filter"
          value={query}
          onChange={(e) => useTablesView.getState().setFilter(table.id, e.target.value)}
        />
        <span className="text-xs text-muted-foreground" data-testid="tables-count">
          {filtered ? `${rows.length} of ${table.rows.length} rows` : `${rows.length} rows`}
        </span>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          data-testid="tables-export-csv"
          disabled={rows.length === 0}
          title="Export the rows shown (current sort and filter) as CSV"
          onClick={() => {
            try {
              exportTableCsv(table.columns, rows, doc.document.name, table.id);
            } catch (error) {
              toast.error(
                `Export failed: ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          }}
        >
          <Download aria-hidden /> Export CSV
        </Button>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto" data-testid="tables-scroll">
        <table
          className="table-fixed caption-bottom text-sm"
          style={{ width: totalWidth }}
          data-testid={`table-${table.id}`}
        >
          <colgroup>
            {table.columns.map((c) => (
              <col key={c.id} style={{ width: c.width ?? 120 }} />
            ))}
            <col style={{ width: ACTION_WIDTH }} />
          </colgroup>
          <TableHeader className="sticky top-0 z-10 bg-background">
            <TableRow>
              {table.columns.map((c) => {
                const active = sort?.columnId === c.id ? sort.direction : null;
                return (
                  <TableHead
                    key={c.id}
                    className={c.numeric ? "text-right" : undefined}
                    aria-sort={
                      active === "asc" ? "ascending" : active === "desc" ? "descending" : "none"
                    }
                  >
                    <button
                      type="button"
                      className="inline-flex max-w-full items-center gap-1 hover:text-foreground"
                      data-testid={`tables-sort-${c.id}`}
                      onClick={() =>
                        useTablesView.getState().setSort(table.id, nextSort(sort, c.id))
                      }
                    >
                      <span className="truncate">{c.header}</span>
                      {active === "asc" && <ArrowUp className="size-3 shrink-0" aria-hidden />}
                      {active === "desc" && <ArrowDown className="size-3 shrink-0" aria-hidden />}
                    </button>
                  </TableHead>
                );
              })}
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {padTop > 0 && (
              <tr aria-hidden style={{ height: padTop }}>
                <td colSpan={table.columns.length + 1} />
              </tr>
            )}
            {items.map((item) => {
              const row = rows[item.index];
              if (!row) return null;
              const selected = isSelected(row, selection);
              return (
                <TableRow
                  key={row.key}
                  style={{ height: ROW_HEIGHT }}
                  className="cursor-default"
                  data-testid="tables-row"
                  data-row-key={row.key}
                  data-state={selected ? "selected" : undefined}
                  onClick={() => selectRow(row)}
                  onDoubleClick={() => showOnCanvas(row)}
                >
                  {table.columns.map((c) => (
                    <TableCell
                      key={c.id}
                      className={`truncate py-0 ${c.numeric ? "text-right tabular-nums" : ""}`}
                      title={c.text(row) || undefined}
                    >
                      {c.text(row)}
                    </TableCell>
                  ))}
                  <TableCell className="py-0">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Show on canvas"
                      title={
                        networkOnly(row)
                          ? "Open in the Networks manager"
                          : "Show on canvas (double-click)"
                      }
                      data-testid="tables-show-on-canvas"
                      onClick={(e) => {
                        e.stopPropagation();
                        showOnCanvas(row);
                      }}
                    >
                      <Crosshair aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
            {padBottom > 0 && (
              <tr aria-hidden style={{ height: padBottom }}>
                <td colSpan={table.columns.length + 1} />
              </tr>
            )}
          </TableBody>
        </table>
        {rows.length === 0 && (
          <p className="p-6 text-center text-sm text-muted-foreground" data-testid="tables-empty">
            {filtered || query
              ? "No rows match the filter."
              : `No ${table.label.toLowerCase()} yet.`}
          </p>
        )}
      </div>
    </div>
  );
}
