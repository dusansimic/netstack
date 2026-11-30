import { getTemplate, templatePortSets } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import { useState } from "react";
import { CountStepper } from "@/components/count-stepper";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { editorStore, type PendingPlacement, useEditorStore } from "@/store";
import { type PortCounts, placeFromStore, summarizeCounts } from "./place";

function PlaceForm({
  template,
  placement,
  viewportCenter,
}: {
  template: DeviceType;
  placement: PendingPlacement;
  viewportCenter: () => { x: number; y: number };
}) {
  const sets = templatePortSets(template);
  const [counts, setCounts] = useState<PortCounts>(() => {
    const last = editorStore.getState().ui.lastPortCounts[template.catalogId] ?? {};
    return Object.fromEntries(sets.map((s) => [s.id, last[s.id] ?? s.count]));
  });
  const { total, breakdown } = summarizeCounts(template, counts);

  const confirm = (final: PortCounts) => {
    const s = editorStore.getState();
    s.rememberPortCounts(template.catalogId, final);
    s.cancelPlacement();
    placeFromStore(template, final, placement.at, viewportCenter);
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        confirm(counts);
      }}
    >
      <DialogHeader>
        <DialogTitle>{template.name}</DialogTitle>
        <DialogDescription>Choose how many ports this device has.</DialogDescription>
      </DialogHeader>
      <div className="my-4 space-y-3">
        {sets.map((set, i) => (
          <div key={set.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm">{set.label}</div>
              <div className="text-xs text-muted-foreground">
                {set.min}–{set.max}
              </div>
            </div>
            <CountStepper
              label={set.label}
              value={counts[set.id] ?? set.count}
              min={set.min}
              max={set.max}
              autoFocus={i === 0}
              onCommit={(n) => setCounts((c) => ({ ...c, [set.id]: n }))}
              onSubmit={(n) => confirm({ ...counts, [set.id]: n })}
              testIds={{
                input: `place-count-${set.id}`,
                dec: `place-dec-${set.id}`,
                inc: `place-inc-${set.id}`,
              }}
            />
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground" data-testid="place-total">
        {total} {total === 1 ? "port" : "ports"}
        {breakdown && ` · ${breakdown}`}
      </p>
      <DialogFooter className="mt-4">
        <Button
          type="button"
          variant="outline"
          data-testid="place-cancel"
          onClick={() => editorStore.getState().cancelPlacement()}
        >
          Cancel
        </Button>
        <Button type="submit" data-testid="place-confirm">
          Add device
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Asks for port counts before a device is placed (`ui.placement`). Mount once. */
export function PlaceDeviceDialog({
  viewportCenter,
}: {
  viewportCenter: () => { x: number; y: number };
}) {
  const placement = useEditorStore((s) => s.ui.placement);
  const template = placement ? getTemplate(placement.catalogId) : undefined;
  const open = placement !== null && template !== undefined;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) editorStore.getState().cancelPlacement();
      }}
    >
      <DialogContent data-testid="place-dialog" className="sm:max-w-sm">
        {placement && template && (
          <PlaceForm
            key={`${placement.catalogId}`}
            template={template}
            placement={placement}
            viewportCenter={viewportCenter}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
