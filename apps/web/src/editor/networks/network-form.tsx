import type { Network } from "@netstack/format";
import { useForm } from "@tanstack/react-form";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { editorStore, networkReferences, useEditorStore } from "@/store";
import { TextRow } from "../inspector/field-rows";
import { PickSelect } from "./ipam-cells";
import {
  NETWORK_COLORS,
  type NetworkField,
  networkFieldPatch,
  networkFormValues,
  validateNetworkField,
} from "./model";

function commitField(networkId: string, field: NetworkField, raw: string) {
  const state = editorStore.getState();
  const network = state.doc.networks.find((n) => n.id === networkId);
  if (!network) return;
  const patch = networkFieldPatch(network, field, raw);
  if (patch) state.updateNetwork(networkId, patch);
}

function ColorSwatches({ network }: { network: Network }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="network-swatches">
      {NETWORK_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Color ${c}`}
          aria-pressed={network.color?.toLowerCase() === c}
          data-testid={`network-swatch-${c}`}
          className={cn(
            "size-5 rounded-full border border-border ring-offset-2 ring-offset-popover",
            network.color?.toLowerCase() === c && "ring-2 ring-foreground",
          )}
          style={{ backgroundColor: c }}
          onClick={() => editorStore.getState().updateNetwork(network.id, { color: c })}
        />
      ))}
    </div>
  );
}

/** Deleting a network clears references to it: tell the user what those are. */
function DeleteNetworkDialog({
  network,
  open,
  onOpenChange,
}: {
  network: Network;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const doc = useEditorStore((s) => s.doc);
  const refs = networkReferences(doc, network.id);
  const lines = [
    refs.untaggedPorts > 0 && `${refs.untaggedPorts} port(s) with this untagged VLAN`,
    refs.taggedPorts > 0 && `${refs.taggedPorts} port(s) carrying it tagged`,
    refs.mgmtDevices > 0 && `${refs.mgmtDevices} device(s) using it as management network`,
    refs.logicalLinks > 0 && `${refs.logicalLinks} logical link(s)`,
    refs.addresses > 0 && `${refs.addresses} documented address(es)`,
    refs.ranges > 0 && `${refs.ranges} range(s)`,
  ].filter(Boolean) as string[];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="network-delete-dialog" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete network “{network.name}”?</DialogTitle>
          <DialogDescription>
            {lines.length > 0
              ? "References to it are cleared and its IP data goes with it:"
              : "Nothing refers to this network."}
          </DialogDescription>
        </DialogHeader>
        {lines.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm" data-testid="network-delete-refs">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            data-testid="network-delete-cancel"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            data-testid="network-delete-confirm"
            onClick={() => {
              onOpenChange(false);
              editorStore.getState().removeNetworks([network.id]);
            }}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Form of one network (remount with `key={network.id}`): fields commit on blur / Enter. */
export function NetworkForm({ network }: { network: Network }) {
  const values = networkFormValues(network);
  const form = useForm({ defaultValues: values });
  const devices = useEditorStore((s) => s.doc.devices);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const text = (
    name: NetworkField,
    label: string,
    opts: { placeholder?: string; mono?: boolean; multiline?: boolean } = {},
  ) => (
    <form.Field
      name={name}
      validators={{ onChange: ({ value }) => validateNetworkField(name, value) }}
    >
      {(field) => (
        <TextRow
          field={field}
          label={label}
          docValue={values[name]}
          onCommit={(v) => commitField(network.id, name, v)}
          testId={`network-${name}`}
          {...opts}
        />
      )}
    </form.Field>
  );

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      noValidate
      data-testid="network-form"
      className="space-y-3"
    >
      <div className="grid grid-cols-2 gap-3">
        {text("name", "Name")}
        {text("vlanId", "VLAN id (1–4094)", { placeholder: "20", mono: true })}
        {text("ipv4Cidr", "IPv4 CIDR", { placeholder: "10.0.20.0/24", mono: true })}
        {text("ipv6Cidr", "IPv6 CIDR", { placeholder: "fd00:20::/64", mono: true })}
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Gateway device</Label>
          <PickSelect
            ariaLabel="Gateway device"
            testId="network-gateway"
            noneLabel="none"
            value={network.gatewayDeviceId}
            options={devices.map((d) => ({ value: d.id, label: d.name }))}
            className="h-8"
            onChange={(v) =>
              editorStore.getState().updateNetwork(network.id, { gatewayDeviceId: v })
            }
          />
        </div>
        <div className="space-y-1.5">
          <ColorSwatches network={network} />
          {text("color", "Color", { placeholder: "#38bdf8", mono: true })}
        </div>
      </div>
      {text("description", "Description", { multiline: true })}
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="network-delete"
          onClick={() => setConfirmDelete(true)}
        >
          <Trash2 aria-hidden /> Delete network
        </Button>
      </div>
      <DeleteNetworkDialog network={network} open={confirmDelete} onOpenChange={setConfirmDelete} />
    </form>
  );
}
