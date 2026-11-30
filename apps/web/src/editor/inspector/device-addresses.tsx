import { type Device, nextFreeAddress } from "@netstack/format";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { editorStore, useEditorStore } from "@/store";
import { CellInput, PickSelect } from "../networks/ipam-cells";
import { addressesOfDevice, checkAddress, networkTag } from "../networks/model";
import { Section } from "./field-rows";

function AssignForm({ device, onDone }: { device: Device; onDone: () => void }) {
  const networks = useEditorStore((s) => s.doc.networks);
  const [networkId, setNetworkId] = useState<string | undefined>(
    () => (networks.find((n) => n.ipv4Cidr ?? n.ipv6Cidr) ?? networks[0])?.id,
  );
  const [typed, setTyped] = useState<string | null>(null);
  const [portId, setPortId] = useState<string | undefined>();
  const network = networks.find((n) => n.id === networkId);
  // Until the user types something the field shows the next free address of the chosen network.
  const address = typed ?? (network ? (nextFreeAddress(network) ?? "") : "");
  const issue = network && address ? checkAddress(network, address) : undefined;
  const canAssign = !!network && address.trim() !== "" && issue?.level !== "error";

  if (networks.length === 0) {
    return (
      <div className="space-y-2" data-testid="device-ip-no-networks">
        <p className="text-xs text-muted-foreground">No networks yet.</p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            onDone();
            editorStore.getState().openNetworks();
          }}
        >
          Open Networks manager
        </Button>
      </div>
    );
  }

  const assign = (text: string = address) => {
    if (!network || !text.trim() || checkAddress(network, text)?.level === "error") return;
    editorStore.getState().addAddress(network.id, {
      address: text.trim(),
      deviceId: device.id,
      ...(portId ? { portId } : {}),
    });
    onDone();
  };

  return (
    <div className="space-y-2.5" data-testid="device-ip-form">
      <p className="text-xs font-medium">Assign address to {device.name}</p>
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Network</Label>
        <PickSelect
          ariaLabel="Network"
          testId="device-ip-network"
          className="h-8"
          noneLabel="choose…"
          value={networkId}
          options={networks.map((n) => ({ value: n.id, label: networkTag(n, n.id) }))}
          onChange={(id) => {
            setNetworkId(id);
            setTyped(null);
          }}
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Address</Label>
        <CellInput
          ariaLabel="Address"
          testId="device-ip-address"
          live
          mono
          className="h-8"
          value={address}
          check={(v) => (network ? checkAddress(network, v) : undefined)}
          onCommit={setTyped}
          onEnter={(v) => assign(v)}
        />
        {issue && (
          <p
            className={
              issue.level === "error" ? "text-xs text-destructive" : "text-xs text-amber-500"
            }
          >
            {issue.message}
          </p>
        )}
      </div>
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Port (optional)</Label>
        <PickSelect
          ariaLabel="Port"
          testId="device-ip-port"
          className="h-8"
          value={portId}
          options={device.ports.map((p) => ({ value: p.id, label: p.name }))}
          onChange={setPortId}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          data-testid="device-ip-confirm"
          disabled={!canAssign}
          onClick={() => assign()}
        >
          Assign
        </Button>
      </div>
    </div>
  );
}

/** IPAM addresses assigned to the device, with "Assign address…" (prefilled with the next free one). */
export function DeviceAddressesSection({ device }: { device: Device }) {
  const networks = useEditorStore((s) => s.doc.networks);
  const [open, setOpen] = useState(false);
  const entries = addressesOfDevice(networks, device.id);
  const portName = (id: string | undefined) => device.ports.find((p) => p.id === id)?.name;
  return (
    <Section title={`IP addresses (${entries.length})`}>
      {entries.length > 0 && (
        <ul className="space-y-1" data-testid="device-ip-list">
          {entries.map(({ network, address }) => (
            <li
              key={address.id}
              className="flex items-center gap-2 text-xs"
              data-testid="device-ip-row"
              data-address={address.address}
            >
              <span className="font-mono">{address.address}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {[portName(address.portId), networkTag(network, network.id)]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${address.address}`}
                data-testid="device-ip-remove"
                onClick={() => editorStore.getState().removeAddresses([address.id])}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" size="sm" data-testid="device-ip-assign">
            <Plus aria-hidden /> Assign address…
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64">
          <AssignForm device={device} onDone={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
    </Section>
  );
}
