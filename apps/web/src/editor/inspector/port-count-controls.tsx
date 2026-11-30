import { type ResolvedPortSet, resolvePortSets } from "@netstack/catalog";
import type { Device } from "@netstack/format";
import { portsInUse } from "@netstack/format";
import { useMemo } from "react";
import { CountStepper } from "@/components/count-stepper";
import { Badge } from "@/components/ui/badge";
import { editorStore, indexDocument, useEditorStore } from "@/store";

interface MinInfo {
  min: number;
  reason: string | undefined;
}

/** Effective minimum of a set (never below its highest in-use port) and why it is raised. */
function effectiveMin(
  device: Device,
  set: ResolvedPortSet,
  inUse: ReadonlySet<string>,
  linked: Record<string, { peerLabel: string }>,
): MinInfo {
  let min = set.min;
  let blocker: Device["ports"][number] | undefined;
  for (const g of set.groups) {
    const group = device.portGroups.find((x) => x.id === g.deviceGroupId);
    if (!group) continue;
    group.portIds.forEach((pid, i) => {
      if (inUse.has(pid) && i + 1 > min) {
        min = i + 1;
        blocker = device.ports.find((p) => p.id === pid);
      }
    });
  }
  if (!blocker) return { min, reason: undefined };
  const peer = linked[blocker.id];
  return {
    min,
    reason: peer
      ? `Port ${blocker.name} is connected to ${peer.peerLabel}. Unplug it first.`
      : `Port ${blocker.name} is in use. Remove what uses it first.`,
  };
}

/** One stepper per resizable port set of `device`; each change is one history entry. */
export function PortCountControls({ device }: { device: Device }) {
  const doc = useEditorStore((s) => s.doc);
  const sets = useMemo(() => resolvePortSets(device), [device]);
  if (sets.length === 0) return null;
  const inUse = portsInUse(doc, device.id);
  const linked = indexDocument(doc).linked.get(device.id) ?? {};
  return (
    <div className="space-y-2" data-testid="port-count-controls">
      {sets.map((set) => {
        const { min, reason } = effectiveMin(device, set, inUse, linked);
        return (
          <div key={set.id} className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span className="truncate">{set.label}</span>
              {set.source === "inferred" && (
                <Badge variant="outline" className="h-4 px-1.5 text-[10px] text-muted-foreground">
                  inferred
                </Badge>
              )}
            </div>
            <CountStepper
              label={set.label}
              value={set.count}
              min={min}
              max={set.max}
              decBlockedReason={min > set.min ? reason : undefined}
              onCommit={(n) => editorStore.getState().resizePortSet(device.id, set.id, n)}
              testIds={{
                input: `port-count-${set.id}`,
                dec: `port-count-dec-${set.id}`,
                inc: `port-count-inc-${set.id}`,
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
