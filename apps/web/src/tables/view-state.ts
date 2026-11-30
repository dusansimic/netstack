import { create } from "zustand";
import type { SortState } from "./model";

interface TablesViewState {
  /** Filter text per table id. */
  filters: Record<string, string>;
  /** Sort per table id (missing / null: document order). */
  sorts: Record<string, SortState | null>;
  setFilter: (tableId: string, query: string) => void;
  setSort: (tableId: string, sort: SortState | null) => void;
}

/** Sort and filter of each tab; kept while the user switches between canvas and tables. */
export const useTablesView = create<TablesViewState>((set) => ({
  filters: {},
  sorts: {},
  setFilter: (tableId, query) => set((s) => ({ filters: { ...s.filters, [tableId]: query } })),
  setSort: (tableId, sort) => set((s) => ({ sorts: { ...s.sorts, [tableId]: sort } })),
}));
