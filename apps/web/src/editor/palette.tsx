import { genericTemplateGroups, vendorGroups } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import {
  Building2,
  DoorOpen,
  Globe,
  Layers,
  type LucideIcon,
  Search,
  Server,
  SquareDashed,
} from "lucide-react";
import { useMemo, useState } from "react";
import { categoryIcon } from "@/canvas/category-icon";
import { useBrandedCatalog } from "@/catalog/branded-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Drag-and-drop payload: the template's catalogId. */
export const TEMPLATE_MIME = "application/x-netstack-template";

/** Drag-and-drop payload of a group item: the group kind. */
export const GROUP_MIME = "application/x-netstack-group";

export type PaletteGroupKind = "site" | "building" | "floor" | "room" | "rack" | "zone";
export const PALETTE_GROUPS: readonly {
  kind: PaletteGroupKind;
  label: string;
  icon: LucideIcon;
}[] = [
  { kind: "site", label: "Site", icon: Globe },
  { kind: "building", label: "Building", icon: Building2 },
  { kind: "floor", label: "Floor", icon: Layers },
  { kind: "room", label: "Room", icon: DoorOpen },
  { kind: "rack", label: "Rack", icon: Server },
  { kind: "zone", label: "Zone", icon: SquareDashed },
];

const matches = (t: DeviceType, q: string) =>
  [t.name, t.category, t.catalogId, t.vendor, t.model, t.partNumber, ...(t.tags ?? [])].some((s) =>
    s?.toLowerCase().includes(q),
  );

function PaletteItem({
  template,
  onAdd,
}: {
  template: DeviceType;
  onAdd: (t: DeviceType) => void;
}) {
  const Icon = categoryIcon(template.category);
  return (
    // biome-ignore lint/a11y/useSemanticElements: draggable <button> does not drag in Firefox
    <div
      role="button"
      tabIndex={0}
      draggable
      title="Drag onto the canvas, or double-click / press Enter to add"
      data-testid={`palette-item-${template.catalogId}`}
      className="flex cursor-grab items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
      onDragStart={(e) => {
        e.dataTransfer.setData(TEMPLATE_MIME, template.catalogId);
        e.dataTransfer.setData("text/plain", template.name);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onDoubleClick={() => onAdd(template)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onAdd(template);
        }
      }}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate">{template.name}</span>
      <span className="ml-auto shrink-0 text-xs text-muted-foreground">
        {template.ports.length > 0 ? template.ports.length : ""}
      </span>
    </div>
  );
}

function GroupItem({
  kind,
  label,
  icon: Icon,
  onAdd,
}: {
  kind: PaletteGroupKind;
  label: string;
  icon: LucideIcon;
  onAdd: (kind: PaletteGroupKind) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: draggable <button> does not drag in Firefox
    <div
      role="button"
      tabIndex={0}
      draggable
      title="Drag onto the canvas, or double-click / press Enter to add"
      data-testid={`palette-group-item-${kind}`}
      className="flex cursor-grab items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
      onDragStart={(e) => {
        e.dataTransfer.setData(GROUP_MIME, kind);
        e.dataTransfer.setData("text/plain", label);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onDoubleClick={() => onAdd(kind)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onAdd(kind);
        }
      }}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate">{label}</span>
    </div>
  );
}

export function Palette({
  onAdd,
  onAddGroup,
}: {
  onAdd: (t: DeviceType) => void;
  onAddGroup: (kind: PaletteGroupKind) => void;
}) {
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const groups = useMemo(
    () =>
      genericTemplateGroups
        .map((g) => ({
          ...g,
          templates: q ? g.templates.filter((t) => matches(t, q)) : g.templates,
        }))
        .filter((g) => g.templates.length > 0),
    [q],
  );
  const status = useBrandedCatalog((s) => s.status);
  const branded = useBrandedCatalog((s) => s.templates);
  const loadBranded = useBrandedCatalog((s) => s.load);
  const vendors = useMemo(
    () =>
      vendorGroups(branded)
        .map((g) => ({
          ...g,
          // A vendor name in the filter shows the whole vendor.
          templates:
            q && !g.label.toLowerCase().includes(q)
              ? g.templates.filter((t) => matches(t, q))
              : g.templates,
        }))
        .filter((g) => g.templates.length > 0),
    [branded, q],
  );
  const showVendors = !q || vendors.length > 0 || status === "loading" || status === "error";
  return (
    <aside
      aria-label="Device palette"
      data-testid="palette"
      className="flex w-64 shrink-0 flex-col border-r"
    >
      <div className="relative border-b p-2">
        <Search
          className="pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          placeholder="Filter devices…"
          aria-label="Filter devices"
          data-testid="palette-filter"
          className="h-8 pl-7"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {(!q ||
          "groups".includes(q) ||
          PALETTE_GROUPS.some((g) => g.label.toLowerCase().includes(q))) && (
          <details open data-testid="palette-groups" className="mb-1">
            <summary className="cursor-pointer select-none rounded px-2 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground hover:bg-accent/50">
              Groups
            </summary>
            <div className="mt-0.5">
              {PALETTE_GROUPS.map((g) => (
                <GroupItem key={g.kind} {...g} onAdd={onAddGroup} />
              ))}
            </div>
          </details>
        )}
        {groups.length === 0 && vendors.length === 0 && status !== "loading" && (
          <p className="p-2 text-sm text-muted-foreground">No devices match “{filter}”.</p>
        )}
        {groups.map((g) => (
          <details key={g.id} open data-testid={`palette-group-${g.id}`} className="mb-1">
            <summary className="cursor-pointer select-none rounded px-2 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground hover:bg-accent/50">
              {g.label}
            </summary>
            <div className="mt-0.5">
              {g.templates.map((t) => (
                <PaletteItem key={t.catalogId} template={t} onAdd={onAdd} />
              ))}
            </div>
          </details>
        ))}
        {showVendors && (
          <section
            aria-label="Vendors"
            data-testid="palette-vendors"
            className="mt-2 border-t pt-2"
          >
            <h2 className="px-2 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Vendors
            </h2>
            {status === "loading" && (
              <p
                className="px-2 py-1 text-sm text-muted-foreground"
                data-testid="palette-vendors-loading"
              >
                Loading vendor models…
              </p>
            )}
            {status === "error" && (
              <div className="flex items-center gap-2 px-2 py-1 text-sm" role="alert">
                <span className="text-destructive">Could not load vendor models.</span>
                <Button
                  variant="outline"
                  size="xs"
                  data-testid="palette-vendors-retry"
                  onClick={() => void loadBranded()}
                >
                  Retry
                </Button>
              </div>
            )}
            {vendors.map((g) => (
              // Remounted when the filter starts or stops so `open` follows it.
              <details
                key={`${g.id}-${q ? "filtered" : "all"}`}
                open={q !== ""}
                data-testid={`palette-vendor-${g.id}`}
                className="mb-1"
              >
                <summary className="cursor-pointer select-none rounded px-2 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground hover:bg-accent/50">
                  {g.label}
                  <span className="ml-1 font-normal normal-case">({g.templates.length})</span>
                </summary>
                <div className="mt-0.5">
                  {g.templates.map((t) => (
                    <PaletteItem key={t.catalogId} template={t} onAdd={onAdd} />
                  ))}
                </div>
              </details>
            ))}
          </section>
        )}
      </div>
    </aside>
  );
}
