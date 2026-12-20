import { allTemplates } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import { useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Toggle } from "@/components/ui/toggle";
import { useBrandedCatalog } from "./branded-store";
import { CatalogDetailSheet } from "./catalog-detail";
import {
  type CatalogFilters,
  categoryGroups,
  filterEntries,
  filtersToParams,
  formFactorLabel,
  NO_FILTERS,
  parseFilters,
  poeLabel,
  portSummary,
  vendorOf,
  vendorsOf,
} from "./model";

const OPEN_PARAM = "id";
const ALL = "all";

function PortBound({
  label,
  testId,
  value,
  onChange,
}: {
  label: string;
  testId: string;
  value: number | undefined;
  onChange: (n: number | undefined) => void;
}) {
  return (
    <Input
      type="number"
      min={0}
      inputMode="numeric"
      aria-label={label}
      placeholder={label}
      data-testid={testId}
      className="h-8 w-28"
      value={value ?? ""}
      onChange={(e) => {
        const n = e.target.valueAsNumber;
        onChange(Number.isInteger(n) && n >= 0 ? n : undefined);
      }}
    />
  );
}

export function CatalogView() {
  const status = useBrandedCatalog((s) => s.status);
  const branded = useBrandedCatalog((s) => s.templates);
  const load = useBrandedCatalog((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `branded` changes when the chunk registers
  const templates = useMemo(() => allTemplates(), [branded]);
  const vendors = useMemo(() => vendorsOf(templates), [templates]);
  const groups = useMemo(() => categoryGroups(templates), [templates]);

  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(params), [params]);
  const update = useCallback(
    (patch: Partial<CatalogFilters>) =>
      setParams((prev) => filtersToParams({ ...parseFilters(prev), ...patch }, prev), {
        replace: true,
      }),
    [setParams],
  );
  const rows = useMemo(() => filterEntries(templates, filters), [templates, filters]);
  const openId = params.get(OPEN_PARAM);
  const open: DeviceType | undefined = openId
    ? templates.find((t) => t.catalogId === openId)
    : undefined;
  const setOpen = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set(OPEN_PARAM, id);
        else next.delete(OPEN_PARAM);
        return next;
      },
      { replace: true },
    );
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  return (
    <section className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Catalog</h1>
        <p className="text-sm text-muted-foreground">
          Device models you can place in the editor: generic presets and branded models.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2" data-testid="catalog-filters">
        <Input
          type="search"
          placeholder="Filter by name, vendor, model, part number…"
          aria-label="Filter catalog"
          data-testid="catalog-filter-text"
          className="h-8 w-72"
          value={filters.text}
          onChange={(e) => update({ text: e.target.value })}
        />
        <Select
          value={filters.group || ALL}
          onValueChange={(v) => update({ group: v === ALL ? "" : v })}
        >
          <SelectTrigger size="sm" aria-label="Category" data-testid="catalog-filter-group">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All categories</SelectItem>
            {groups.map((g) => (
              <SelectItem key={g.id} value={g.id}>
                {g.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <PortBound
          label="Min ports"
          testId="catalog-filter-min"
          value={filters.minPorts}
          onChange={(n) => update({ minPorts: n })}
        />
        <PortBound
          label="Max ports"
          testId="catalog-filter-max"
          value={filters.maxPorts}
          onChange={(n) => update({ maxPorts: n })}
        />
        <Toggle
          variant="outline"
          size="sm"
          pressed={filters.poe}
          onPressedChange={(poe) => update({ poe })}
          data-testid="catalog-filter-poe"
        >
          Has PoE
        </Toggle>
        <Toggle
          variant="outline"
          size="sm"
          pressed={filters.sfp}
          onPressedChange={(sfp) => update({ sfp })}
          data-testid="catalog-filter-sfp"
        >
          Has SFP
        </Toggle>
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            data-testid="catalog-filter-clear"
            onClick={() => update(NO_FILTERS)}
          >
            Clear filters
          </Button>
        )}
      </div>

      <fieldset className="flex flex-wrap items-center gap-1.5" aria-label="Vendors">
        <span className="mr-1 text-xs uppercase tracking-wide text-muted-foreground">Vendor</span>
        {vendors.map((v) => (
          <Toggle
            key={v}
            variant="outline"
            size="sm"
            pressed={filters.vendors.includes(v)}
            onPressedChange={(on) =>
              update({
                vendors: on ? [...filters.vendors, v] : filters.vendors.filter((x) => x !== v),
              })
            }
            data-testid={`catalog-filter-vendor-${v}`}
          >
            {v}
          </Toggle>
        ))}
        {status === "loading" && (
          <span className="text-xs text-muted-foreground" data-testid="catalog-loading">
            Loading branded models…
          </span>
        )}
        {status === "error" && (
          <span className="flex items-center gap-2 text-xs text-destructive" role="alert">
            Could not load branded models.
            <Button variant="outline" size="xs" onClick={() => void load()}>
              Retry
            </Button>
          </span>
        )}
      </fieldset>

      <p className="text-sm text-muted-foreground" aria-live="polite" data-testid="catalog-count">
        {rows.length} of {templates.length} models
      </p>

      <Table data-testid="catalog-table">
        <TableHeader>
          <TableRow>
            <TableHead>Vendor</TableHead>
            <TableHead>Model</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Ports</TableHead>
            <TableHead>PoE</TableHead>
            <TableHead>Form factor</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((t) => (
            <TableRow key={t.catalogId} data-testid={`catalog-row-${t.catalogId}`}>
              <TableCell>{vendorOf(t)}</TableCell>
              <TableCell>
                <button
                  type="button"
                  className="text-left font-medium text-primary underline-offset-2 hover:underline"
                  data-testid={`catalog-open-${t.catalogId}`}
                  onClick={() => setOpen(t.catalogId)}
                >
                  {t.model ?? t.name}
                </button>
              </TableCell>
              <TableCell>{t.category}</TableCell>
              <TableCell>{portSummary(t)}</TableCell>
              <TableCell>{poeLabel(t) || "—"}</TableCell>
              <TableCell>{formFactorLabel(t) || "—"}</TableCell>
            </TableRow>
          ))}
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-muted-foreground">
                No models match the filters.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <CatalogDetailSheet template={open} onClose={() => setOpen(null)} />
    </section>
  );
}
