import type { Device, Network } from "@netstack/format";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { editorStore, useEditorStore } from "@/store";
import { PickSelect } from "../networks/ipam-cells";
import { networkTag } from "../networks/model";

interface VlanDraft {
  untagged: string | undefined;
  tagged: string[];
}

/** The VLAN assignment the ports have in common; empty when they differ. */
export function commonVlan(
  device: Pick<Device, "ports">,
  portIds: readonly string[],
): { draft: VlanDraft; mixed: boolean } {
  const ports = device.ports.filter((p) => portIds.includes(p.id));
  const first = ports[0];
  const key = (p: (typeof ports)[number]) =>
    JSON.stringify([
      p.vlan?.untaggedNetworkId ?? null,
      [...(p.vlan?.taggedNetworkIds ?? [])].sort(),
    ]);
  if (!first || ports.some((p) => key(p) !== key(first))) {
    return { draft: { untagged: undefined, tagged: [] }, mixed: ports.length > 1 };
  }
  return {
    draft: {
      untagged: first.vlan?.untaggedNetworkId,
      tagged: [...(first.vlan?.taggedNetworkIds ?? [])],
    },
    mixed: false,
  };
}

function VlanForm({
  device,
  portIds,
  networks,
  onDone,
}: {
  device: Device;
  portIds: readonly string[];
  networks: readonly Network[];
  onDone: () => void;
}) {
  const [{ draft: initial, mixed }] = useState(() => commonVlan(device, portIds));
  const [untagged, setUntagged] = useState(initial.untagged);
  const [tagged, setTagged] = useState(initial.tagged);
  const options = networks.map((n) => ({ value: n.id, label: networkTag(n, n.id) }));
  const toggle = (id: string, on: boolean) =>
    setTagged((t) => (on ? [...t.filter((x) => x !== id), id] : t.filter((x) => x !== id)));
  return (
    <div className="space-y-2.5" data-testid="vlan-popover">
      <p className="text-xs font-medium">
        {portIds.length === 1 ? "Port VLANs" : `VLANs of ${portIds.length} ports`}
      </p>
      {mixed && (
        <p className="text-xs text-muted-foreground" data-testid="vlan-mixed">
          The selected ports differ; applying replaces their VLANs.
        </p>
      )}
      {networks.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No networks yet. Add some in the Networks manager.
        </p>
      ) : (
        <>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Untagged network</Label>
            <PickSelect
              ariaLabel="Untagged network"
              testId="vlan-untagged"
              noneLabel="none"
              value={untagged}
              options={options}
              className="h-8"
              onChange={(id) => {
                setUntagged(id);
                if (id) setTagged((t) => t.filter((x) => x !== id));
              }}
            />
          </div>
          <fieldset className="space-y-1">
            <legend className="text-xs text-muted-foreground">Tagged networks (trunk)</legend>
            <div className="max-h-40 space-y-1 overflow-y-auto">
              {networks.map((n) => (
                <label
                  key={n.id}
                  className="flex items-center gap-2 text-xs data-[disabled=true]:opacity-50"
                  data-disabled={n.id === untagged}
                >
                  <input
                    type="checkbox"
                    className="size-3.5 accent-primary"
                    data-testid={`vlan-tagged-${n.id}`}
                    disabled={n.id === untagged}
                    checked={tagged.includes(n.id)}
                    onChange={(e) => toggle(n.id, e.target.checked)}
                  />
                  <span
                    className="size-2.5 rounded-full border border-border"
                    style={{ backgroundColor: n.color ?? "transparent" }}
                    aria-hidden
                  />
                  {networkTag(n, n.id)}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          data-testid="vlan-apply"
          disabled={networks.length === 0}
          onClick={() => {
            editorStore.getState().setPortVlans(device.id, portIds, {
              untaggedNetworkId: untagged ?? null,
              taggedNetworkIds: tagged,
            });
            onDone();
          }}
        >
          Apply
        </Button>
      </div>
    </div>
  );
}

/** Popover that edits the VLANs of one or several ports of a device (one history entry on Apply). */
export function VlanPopover({
  device,
  portIds,
  children,
  align = "end",
}: {
  device: Device;
  portIds: readonly string[];
  /** The trigger element (rendered as the popover trigger, `asChild`). */
  children: React.ReactNode;
  align?: "start" | "center" | "end";
}) {
  const [open, setOpen] = useState(false);
  const networks = useEditorStore((s) => s.doc.networks);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-64">
        <VlanForm
          device={device}
          portIds={portIds}
          networks={networks}
          onDone={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
