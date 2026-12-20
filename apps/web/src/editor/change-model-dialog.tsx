import { allTemplates, groupIdOf, groupTemplates } from "@netstack/catalog";
import {
  type ModelChangeOverrides,
  planModelChange,
  usedPortIdsOf,
} from "@netstack/catalog/change-model";
import type { Device, DeviceType } from "@netstack/format";
import { useEffect, useMemo, useState } from "react";
import { categoryLabel } from "@/canvas/category-icon";
import { useBrandedCatalog } from "@/catalog/branded-store";
import { FaceplatePreview } from "@/catalog/faceplate-preview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { editorStore, useEditorStore } from "@/store";

const NONE = "none";

const modelName = (t: Pick<DeviceType, "name">) => t.name;

function PickStep({
  device,
  onPick,
  onCancel,
}: {
  device: Device;
  onPick: (template: DeviceType) => void;
  onCancel: () => void;
}) {
  const status = useBrandedCatalog((s) => s.status);
  const load = useBrandedCatalog((s) => s.load);
  const groupId = groupIdOf(device.category);
  const [sameGroup, setSameGroup] = useState(true);
  // `status` changes when the branded chunk registers its templates.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  const groups = useMemo(
    () =>
      groupTemplates(
        allTemplates().filter((t) => t.category !== "vm" && t.category !== "container"),
      ),
    [status],
  );
  const shown = sameGroup ? groups.filter((g) => g.id === groupId) : groups;
  const groupLabel = groups.find((g) => g.id === groupId)?.label ?? groupId;

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change model of {device.name}</DialogTitle>
        <DialogDescription>
          Pick the new model. Cables stay on ports that have a match.
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Button
          type="button"
          variant={sameGroup ? "secondary" : "outline"}
          size="sm"
          aria-pressed={sameGroup}
          data-testid="change-model-group-filter"
          onClick={() => setSameGroup((v) => !v)}
        >
          {sameGroup ? `Only ${groupLabel} ✕` : "All groups"}
        </Button>
        {status === "loading" && (
          <span data-testid="change-model-loading">Loading vendor models…</span>
        )}
        {status === "error" && (
          <span className="text-destructive" data-testid="change-model-error">
            Vendor models did not load.{" "}
            <button type="button" className="underline" onClick={() => void load()}>
              Retry
            </button>
          </span>
        )}
      </div>
      <Command className="border" data-testid="change-model-list">
        <CommandInput placeholder="Search models…" data-testid="change-model-search" />
        <CommandList className="max-h-80">
          <CommandEmpty>No model found.</CommandEmpty>
          {shown.map((g) => (
            <CommandGroup key={g.id} heading={g.label}>
              {g.templates.map((t) => (
                <CommandItem
                  key={t.catalogId}
                  value={[t.catalogId, t.name, t.vendor, t.model, t.partNumber, ...(t.tags ?? [])]
                    .filter(Boolean)
                    .join(" ")}
                  data-testid={`change-model-item-${t.catalogId}`}
                  onSelect={() => onPick(t)}
                >
                  <span className="truncate">{modelName(t)}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {categoryLabel(t.category)} · {t.ports.length} ports
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          data-testid="change-model-cancel"
          onClick={onCancel}
        >
          Cancel
        </Button>
      </DialogFooter>
    </>
  );
}

function ReviewStep({
  device,
  template,
  onBack,
  onDone,
}: {
  device: Device;
  template: DeviceType;
  onBack: () => void;
  onDone: () => void;
}) {
  const doc = useEditorStore((s) => s.doc);
  const [overrides, setOverrides] = useState<ModelChangeOverrides>({});
  const plan = useMemo(
    () => planModelChange(device, template, doc, overrides),
    [device, template, doc, overrides],
  );
  const used = useMemo(() => usedPortIdsOf(device, doc), [device, doc]);
  if (!plan.ok) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Change model</DialogTitle>
          <DialogDescription data-testid="change-model-invalid">
            The port choices are not valid ({plan.error}). Go back and try again.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onBack}>
            Back
          </Button>
        </DialogFooter>
      </>
    );
  }

  const usedPorts = device.ports.filter((p) => used.has(p.id));
  const owners = new Map<number, string>();
  for (const [portId, target] of Object.entries(plan.mapping)) {
    if (target !== null) owners.set(target, portId);
  }
  const targetOf = (portId: string) => plan.mapping[portId] ?? null;
  const highlighted = new Set(
    usedPorts.flatMap((p) => {
      const t = targetOf(p.id);
      const id = t === null ? undefined : template.ports[t]?.id;
      return id ? [id] : [];
    }),
  );
  const links = doc.links.filter((l) => l.a.deviceId === device.id || l.b.deviceId === device.id);
  const usesOf = (portId: string): string => {
    const parts: string[] = [];
    if (
      links.some((l) => [l.a, l.b].some((r) => r.deviceId === device.id && r.portId === portId))
    ) {
      parts.push("cable");
    }
    if (
      doc.logicalLinks.some((ll) =>
        ll.endpoints.some((e) => e.deviceId === device.id && e.portId === portId),
      )
    ) {
      parts.push("logical link");
    }
    if (
      doc.networks.some((n) =>
        n.addresses?.some((a) => a.deviceId === device.id && a.portId === portId),
      )
    ) {
      parts.push("IP address");
    }
    return parts.join(", ");
  };

  const choose = (portId: string, value: string) => {
    const target = value === NONE ? null : Number(value);
    // Pin the choices of all used ports, so one change does not move the others.
    const next: Record<string, number | null> = { ...overrides };
    for (const p of usedPorts) next[p.id] = targetOf(p.id);
    next[portId] = target;
    if (target !== null) {
      for (const [other, t] of Object.entries(plan.mapping)) {
        if (other !== portId && t === target && !used.has(other)) next[other] = null;
      }
    }
    setOverrides(next);
  };

  const { effects } = plan;
  const apply = () => {
    if (editorStore.getState().changeDeviceModel(device.id, template.catalogId, overrides)) {
      onDone();
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {device.model ?? device.name} to {template.name}
        </DialogTitle>
        <DialogDescription>
          Check where the used ports go. Other ports follow the faceplate order.
        </DialogDescription>
      </DialogHeader>
      <div className="max-h-[60vh] space-y-3 overflow-auto" data-testid="change-model-review">
        <div className="overflow-x-auto rounded-md border p-2" data-testid="change-model-preview">
          <FaceplatePreview device={template} selectedPortIds={highlighted} />
        </div>
        {usedPorts.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="change-model-no-used">
            No port of this device is in use. Nothing is lost.
          </p>
        ) : (
          <Table data-testid="change-model-table" className="text-xs">
            <TableHeader>
              <TableRow>
                <TableHead className="h-7 px-1">Old port</TableHead>
                <TableHead className="h-7 px-1">Used by</TableHead>
                <TableHead className="h-7 px-1">New port</TableHead>
                <TableHead className="h-7 px-1">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usedPorts.map((p) => {
                const target = targetOf(p.id);
                return (
                  <TableRow key={p.id} data-testid={`change-model-row-${p.id}`}>
                    <TableCell className="px-1 py-1 font-medium">
                      {p.name}
                      <span className="ml-1 text-muted-foreground">{p.connector}</span>
                    </TableCell>
                    <TableCell className="px-1 py-1 text-muted-foreground">
                      {usesOf(p.id)}
                    </TableCell>
                    <TableCell className="px-1 py-1">
                      <Select
                        value={target === null ? NONE : String(target)}
                        onValueChange={(v) => choose(p.id, v)}
                      >
                        <SelectTrigger
                          size="sm"
                          className="w-44"
                          aria-label={`New port for ${p.name}`}
                          data-testid={`change-model-target-${p.id}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Remove (no port)</SelectItem>
                          {template.ports.map((np, i) => {
                            const owner = owners.get(i);
                            const taken = owner !== undefined && owner !== p.id && used.has(owner);
                            return (
                              <SelectItem
                                key={np.id}
                                value={String(i)}
                                disabled={taken}
                                data-testid={`change-model-option-${i}`}
                              >
                                {np.name} · {np.connector}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="px-1 py-1">
                      <Badge
                        variant={target === null ? "destructive" : "secondary"}
                        data-testid={`change-model-status-${p.id}`}
                      >
                        {target === null ? "removed" : "kept"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <p className="text-sm" data-testid="change-model-effects">
          Removed: {effects.removedLinkIds.length} cable
          {effects.removedLinkIds.length === 1 ? "" : "s"}, {effects.endpoints.length} logical link
          endpoint{effects.endpoints.length === 1 ? "" : "s"} unbound, {effects.addresses.length} IP
          address{effects.addresses.length === 1 ? "" : "es"} unbound.
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" data-testid="change-model-back" onClick={onBack}>
          Back
        </Button>
        <Button type="button" data-testid="change-model-apply" onClick={apply}>
          Apply
        </Button>
      </DialogFooter>
    </>
  );
}

/** "Change model…" dialog of the device inspector: pick a model, review the port mapping, apply. */
export function ChangeModelDialog({
  device,
  open,
  onOpenChange,
}: {
  device: Device;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [picked, setPicked] = useState<DeviceType | null>(null);
  const close = () => {
    onOpenChange(false);
    setPicked(null);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent data-testid="change-model-dialog" className="sm:max-w-3xl">
        {picked ? (
          <ReviewStep
            key={picked.catalogId}
            device={device}
            template={picked}
            onBack={() => setPicked(null)}
            onDone={close}
          />
        ) : (
          <PickStep device={device} onPick={setPicked} onCancel={close} />
        )}
      </DialogContent>
    </Dialog>
  );
}
