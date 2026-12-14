import type { Device, ViewNodeDisplay } from "@netstack/format";
import { useForm } from "@tanstack/react-form";
import { Copy, Trash2 } from "lucide-react";
import { useState } from "react";
import { categoryIcon, categoryLabel } from "@/canvas/category-icon";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { editorStore, indexDocument, useEditorStore } from "@/store";
import { ChangeModelDialog } from "../change-model-dialog";
import { PickSelect } from "../networks/ipam-cells";
import { networkTag, portVlanLabel } from "../networks/model";
import { DeviceAddressesSection } from "./device-addresses";
import { type Option, Section, SelectRow, TextRow } from "./field-rows";
import {
  CAPABILITY_FLAGS,
  type CapabilityFlag,
  capabilityFlagPatch,
  DEVICE_CATEGORIES,
  type DeviceField,
  type DeviceTextField,
  DISPLAY_MODES,
  deviceFieldPatch,
  deviceFormValues,
  validateDeviceField,
} from "./fields";
import { selectDevice, selectLogicalLink } from "./navigation";
import { PlacementSection } from "./placement-section";
import { PortCountControls } from "./port-count-controls";
import { VlanPopover } from "./vlan-popover";

const DISPLAY_OPTIONS: Option[] = DISPLAY_MODES.map((m) => ({ value: m, label: m }));

const shortSpeed = (mbps: number) => (mbps >= 1000 ? `${mbps / 1000}G` : `${mbps}M`);

function categoryOptions(current: string): Option[] {
  const known: string[] = [...DEVICE_CATEGORIES];
  if (!known.includes(current)) known.unshift(current);
  return known.map((c) => ({ value: c, label: categoryLabel(c as Device["category"]) }));
}

/** Writes one field of the device to the document (one history entry), if it changed and is valid. */
function commitDevice(deviceId: string, field: DeviceTextField | "category", raw: string) {
  const state = editorStore.getState();
  const device = state.doc.devices.find((d) => d.id === deviceId);
  if (!device) return;
  const patch = deviceFieldPatch(device, field, raw);
  if (patch) state.updateDevice(deviceId, patch);
}

const CAPABILITY_LABELS: Record<CapabilityFlag, string> = {
  layer3: "Routing",
  managed: "Managed",
  wireless: "Wi-Fi",
  controller: "Controller",
  nvr: "NVR",
};

/** Writes one capability flag (one history entry), if it changed. */
function commitCapability(deviceId: string, flag: CapabilityFlag, on: boolean) {
  const state = editorStore.getState();
  const device = state.doc.devices.find((d) => d.id === deviceId);
  if (!device) return;
  const patch = capabilityFlagPatch(device, flag, on);
  if (patch) state.updateDevice(deviceId, patch);
}

function PortsTable({ device }: { device: Device }) {
  const doc = useEditorStore((s) => s.doc);
  const linked = indexDocument(doc).linked.get(device.id) ?? {};
  const networks = new Map(doc.networks.map((n) => [n.id, n]));
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  if (device.ports.length === 0) {
    return <p className="text-xs text-muted-foreground">This device has no ports.</p>;
  }
  // Ports that were removed meanwhile (resize, undo) drop out of the selection.
  const selected = device.ports.filter((p) => checked.has(p.id)).map((p) => p.id);
  const allChecked = selected.length === device.ports.length;
  const toggle = (id: string, on: boolean) => {
    const next = new Set(checked);
    if (on) next.add(id);
    else next.delete(id);
    setChecked(next);
  };
  return (
    <div className="space-y-2">
      <VlanPopover device={device} portIds={selected} align="start">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="ports-set-vlans"
          disabled={selected.length === 0}
        >
          Set VLANs for selected ports{selected.length > 0 ? ` (${selected.length})` : ""}
        </Button>
      </VlanPopover>
      <Table data-testid="ports-table" className="text-xs">
        <TableHeader>
          <TableRow>
            <TableHead className="h-7 w-5 px-1">
              <input
                type="checkbox"
                className="size-3.5 accent-primary"
                aria-label="Select all ports"
                data-testid="ports-select-all"
                checked={allChecked}
                onChange={(e) =>
                  setChecked(e.target.checked ? new Set(device.ports.map((p) => p.id)) : new Set())
                }
              />
            </TableHead>
            <TableHead className="h-7 px-1">Port</TableHead>
            <TableHead className="h-7 px-1">Type</TableHead>
            <TableHead className="h-7 px-1">Speed</TableHead>
            <TableHead className="h-7 px-1">PoE</TableHead>
            <TableHead className="h-7 px-1">VLAN</TableHead>
            <TableHead className="h-7 px-1">Peer</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {device.ports.map((p) => {
            const peer = linked[p.id];
            const vlan = portVlanLabel(p, networks);
            return (
              <TableRow key={p.id} data-testid={`port-row-${p.id}`}>
                <TableCell className="px-1 py-1">
                  <input
                    type="checkbox"
                    className="size-3.5 accent-primary"
                    aria-label={`Select port ${p.name}`}
                    data-testid={`port-select-${p.id}`}
                    checked={checked.has(p.id)}
                    onChange={(e) => toggle(p.id, e.target.checked)}
                  />
                </TableCell>
                <TableCell className="px-1 py-1 font-medium">{p.name}</TableCell>
                <TableCell className="px-1 py-1 text-muted-foreground">{p.connector}</TableCell>
                <TableCell className="px-1 py-1 text-muted-foreground">
                  {p.speedsMbps?.length ? p.speedsMbps.map(shortSpeed).join("/") : "–"}
                </TableCell>
                <TableCell className="px-1 py-1 text-muted-foreground">
                  {p.poe?.role ?? "–"}
                </TableCell>
                <TableCell className="px-1 py-1 whitespace-normal">
                  <VlanPopover device={device} portIds={[p.id]}>
                    <button
                      type="button"
                      data-testid={`port-vlan-${p.id}`}
                      title="Set VLANs"
                      className={cn(
                        "text-left hover:underline",
                        vlan ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {vlan || "–"}
                    </button>
                  </VlanPopover>
                </TableCell>
                <TableCell className="px-1 py-1 whitespace-normal">
                  {peer ? (
                    <button
                      type="button"
                      data-testid={`port-peer-${p.id}`}
                      className="text-left text-sky-400 hover:underline"
                      onClick={() => selectDevice(peer.peerDeviceId)}
                    >
                      {peer.peerLabel}
                    </button>
                  ) : (
                    <span className="text-muted-foreground">— free —</span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** Management network select (`mgmt.networkId`). */
function MgmtNetworkRow({ device }: { device: Device }) {
  const networks = useEditorStore((s) => s.doc.networks);
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">Network</Label>
      <PickSelect
        ariaLabel="Management network"
        testId="inspector-mgmt-network"
        className="h-8"
        noneLabel="none"
        value={device.mgmt?.networkId}
        options={networks.map((n) => ({ value: n.id, label: networkTag(n, n.id) }))}
        onChange={(networkId) => {
          const mgmt = { ...device.mgmt, networkId };
          if (networkId === undefined) delete mgmt.networkId;
          editorStore
            .getState()
            .updateDevice(device.id, { mgmt: Object.keys(mgmt).length > 0 ? mgmt : undefined });
        }}
      />
    </div>
  );
}

function LogicalLinksList({ deviceId }: { deviceId: string }) {
  const doc = useEditorStore((s) => s.doc);
  const mine = doc.logicalLinks.filter((l) => l.endpoints.some((e) => e.deviceId === deviceId));
  if (mine.length === 0) return null;
  const name = (id: string) => doc.devices.find((d) => d.id === id)?.name ?? id;
  return (
    <Section title={`Logical links (${mine.length})`}>
      <ul className="space-y-1" data-testid="device-logical-links">
        {mine.map((l) => {
          const peers = l.endpoints
            .filter((e) => e.deviceId !== deviceId)
            .map((e) => name(e.deviceId));
          return (
            <li key={l.id}>
              <button
                type="button"
                data-testid={`device-logical-${l.id}`}
                className="w-full truncate text-left text-sm text-sky-400 hover:underline"
                onClick={() => selectLogicalLink(l.id)}
              >
                {l.kind} · {peers.join(", ")}
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function DeviceForm({ device, display }: { device: Device; display: ViewNodeDisplay }) {
  const values = deviceFormValues(device, display);
  const form = useForm({ defaultValues: values });
  const [changeModelOpen, setChangeModelOpen] = useState(false);
  const hostName = useEditorStore((s) =>
    device.hostId ? s.doc.devices.find((d) => d.id === device.hostId)?.name : undefined,
  );
  const Icon = categoryIcon(device.category);

  const text = (
    name: DeviceTextField,
    label: string,
    opts: { placeholder?: string; mono?: boolean; multiline?: boolean } = {},
  ) => (
    <form.Field
      name={name}
      validators={{ onChange: ({ value }) => validateDeviceField(name as DeviceField, value) }}
    >
      {(field) => (
        <TextRow
          field={field}
          label={label}
          docValue={values[name]}
          onCommit={(v) => commitDevice(device.id, name, v)}
          testId={`inspector-${name}`}
          {...opts}
        />
      )}
    </form.Field>
  );

  return (
    <form onSubmit={(e) => e.preventDefault()} data-testid="inspector-device" noValidate>
      <div className="flex items-center gap-2 border-b px-3 py-2.5">
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{device.name}</div>
          <div className="text-xs text-muted-foreground">
            {categoryLabel(device.category)}
            {hostName && ` · hosted on ${hostName}`}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Duplicate (Ctrl+D)"
          aria-label="Duplicate device"
          data-testid="inspector-duplicate"
          onClick={() => editorStore.getState().duplicateDevices([device.id])}
        >
          <Copy aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Delete (Del)"
          aria-label="Delete device"
          data-testid="inspector-delete"
          onClick={() => editorStore.getState().deleteSelection()}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>

      <Section title="General">
        {text("name", "Name")}
        {text("hostname", "Hostname", { mono: true })}
        <form.Field name="category">
          {(field) => (
            <SelectRow
              field={field}
              label="Category"
              docValue={values.category}
              options={categoryOptions(device.category)}
              onCommit={(v) => commitDevice(device.id, "category", v)}
              testId="inspector-category"
            />
          )}
        </form.Field>
        <form.Field name="display">
          {(field) => (
            <SelectRow
              field={field}
              label="Display mode"
              docValue={values.display}
              options={DISPLAY_OPTIONS}
              onCommit={(v) =>
                editorStore.getState().setDeviceDisplay(device.id, v as ViewNodeDisplay)
              }
              testId="inspector-display"
            />
          )}
        </form.Field>
      </Section>

      <PlacementSection device={device} />

      <Section title="Hardware">
        {text("vendor", "Vendor")}
        {text("model", "Model")}
        {!device.virtual && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="inspector-change-model"
              onClick={() => setChangeModelOpen(true)}
            >
              Change model…
            </Button>
            <ChangeModelDialog
              device={device}
              open={changeModelOpen}
              onOpenChange={setChangeModelOpen}
            />
          </>
        )}
        {text("serial", "Serial", { mono: true })}
        {text("assetTag", "Asset tag", { mono: true })}
      </Section>

      <Section title="Features">
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {CAPABILITY_FLAGS.map((flag) => (
            <label key={flag} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-3.5 accent-primary"
                data-testid={`inspector-cap-${flag}`}
                checked={device.capabilities?.[flag] === true}
                onChange={(e) => commitCapability(device.id, flag, e.target.checked)}
              />
              {CAPABILITY_LABELS[flag]}
            </label>
          ))}
        </div>
        {text("poeBudgetW", "PoE budget (W)", { placeholder: "e.g. 120", mono: true })}
      </Section>

      <Section title="Management">
        {text("mgmtIpv4", "IPv4", { placeholder: "10.0.0.2", mono: true })}
        {text("mgmtIpv6", "IPv6", { placeholder: "fd00::2", mono: true })}
        {text("mgmtUrl", "URL", { placeholder: "https://10.0.0.2", mono: true })}
        <MgmtNetworkRow device={device} />
      </Section>

      <DeviceAddressesSection device={device} />

      <Section title="Notes">
        {text("tags", "Tags (comma separated)", { placeholder: "core, rack-a" })}
        {text("notes", "Notes", { multiline: true })}
      </Section>

      <LogicalLinksList deviceId={device.id} />

      <Section title={`Ports (${device.ports.length})`}>
        <PortCountControls device={device} />
        <PortsTable device={device} />
      </Section>
    </form>
  );
}
