import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { editorStore, useEditorStore } from "@/store";
import { IpamPanel } from "./ipam-panel";
import { cidrsText, nextNetworkColor } from "./model";
import { NetworkForm } from "./network-form";

function addNetwork() {
  const state = editorStore.getState();
  const id = state.addNetwork({ color: nextNetworkColor(state.doc.networks) });
  state.setNetworksDialog({ networkId: id });
}

/**
 * Networks manager (`ui.networksDialog`): list of networks on the left, the selected network's
 * form and IPAM (addresses, ranges) on the right. Mount once.
 */
export function NetworksDialog() {
  const open = useEditorStore((s) => s.ui.networksDialog.open);
  const selectedId = useEditorStore((s) => s.ui.networksDialog.networkId);
  const networks = useEditorStore((s) => s.doc.networks);
  const devices = useEditorStore((s) => s.doc.devices);
  const selected = networks.find((n) => n.id === selectedId) ?? networks[0];

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) editorStore.getState().closeNetworks();
      }}
    >
      <DialogContent
        data-testid="networks-dialog"
        className="flex h-[85vh] max-h-[52rem] flex-col gap-3 sm:max-w-6xl"
      >
        <DialogHeader>
          <DialogTitle>Networks</DialogTitle>
          <DialogDescription>
            VLANs and subnets of this document, with the IP addresses and ranges documented in them.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex w-64 shrink-0 flex-col gap-2">
            <Button variant="outline" size="sm" data-testid="network-add" onClick={addNetwork}>
              <Plus aria-hidden /> Add network
            </Button>
            <ul
              className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1"
              data-testid="network-list"
            >
              {networks.length === 0 && (
                <li className="px-2 py-3 text-sm text-muted-foreground" data-testid="network-empty">
                  No networks yet.
                </li>
              )}
              {networks.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    data-testid={`network-item-${n.id}`}
                    data-network-name={n.name}
                    aria-current={n.id === selected?.id}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent",
                      n.id === selected?.id && "bg-accent",
                    )}
                    onClick={() => editorStore.getState().setNetworksDialog({ networkId: n.id })}
                  >
                    <span
                      className="mt-1 size-3 shrink-0 rounded-full border border-border"
                      style={{ backgroundColor: n.color ?? "transparent" }}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="truncate font-medium">{n.name}</span>
                        {n.vlanId !== undefined && (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            VLAN {n.vlanId}
                          </span>
                        )}
                      </span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {cidrsText(n) || "no CIDR"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div
            className="min-w-0 flex-1 space-y-4 overflow-y-auto pr-1"
            data-testid="network-detail"
          >
            {selected ? (
              <>
                <NetworkForm key={selected.id} network={selected} />
                <div className="border-t pt-3">
                  <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    IP address management
                  </h3>
                  <IpamPanel network={selected} devices={devices} />
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Add a network to document VLANs, subnets and IP addresses.
              </p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
