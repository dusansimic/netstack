import {
  compareIp,
  type Device,
  type IpAddress,
  type IpRange,
  type Network,
  nextFreeAddress,
  normalizeIp,
} from "@netstack/format";
import { Plus, Trash2, Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { editorStore } from "@/store";
import { CellInput, type PickOption, PickSelect } from "./ipam-cells";
import {
  checkAddress,
  checkRange,
  IP_STATUSES,
  ipv4Utilization,
  RANGE_PURPOSES,
  rangeSize,
} from "./model";

const th = "h-7 px-1 text-xs";
const td = "px-1 py-1";

const deviceOptions = (devices: readonly Device[]): PickOption[] =>
  devices.map((d) => ({ value: d.id, label: d.name }));

const portOptions = (devices: readonly Device[], deviceId: string | undefined): PickOption[] =>
  (devices.find((d) => d.id === deviceId)?.ports ?? []).map((p) => ({
    value: p.id,
    label: p.label ? `${p.name} (${p.label})` : p.name,
  }));

const STATUS_OPTIONS: PickOption[] = IP_STATUSES.map((s) => ({ value: s, label: s }));
const PURPOSE_OPTIONS: PickOption[] = RANGE_PURPOSES.map((s) => ({ value: s, label: s }));

/** "used / usable" bar of an IPv4 network (addresses plus ranges). */
export function UtilizationBar({ network }: { network: Network }) {
  const u = ipv4Utilization(network);
  if (!u) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="network-utilization">
        Utilization needs an IPv4 CIDR.
      </p>
    );
  }
  const color =
    u.level === "full" ? "bg-red-500" : u.level === "warn" ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="space-y-1" data-testid="network-utilization" data-level={u.level}>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>IPv4 utilization</span>
        <span data-testid="network-utilization-text">
          {u.used} / {u.usable} ({Math.round(u.ratio * 100)} %)
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="IPv4 utilization"
        aria-valuemin={0}
        aria-valuemax={u.usable}
        aria-valuenow={u.used}
      >
        <div className={cn("h-full", color)} style={{ width: `${Math.round(u.ratio * 100)}%` }} />
      </div>
    </div>
  );
}

interface AddressDraft {
  address: string;
  deviceId: string | undefined;
  portId: string | undefined;
  dnsName: string;
  status: string | undefined;
  description: string;
}
const EMPTY_ADDRESS: AddressDraft = {
  address: "",
  deviceId: undefined,
  portId: undefined,
  dnsName: "",
  status: undefined,
  description: "",
};

function AddressRow({
  network,
  address,
  devices,
}: {
  network: Network;
  address: IpAddress;
  devices: readonly Device[];
}) {
  const s = () => editorStore.getState();
  return (
    <TableRow data-testid="ipam-address-row" data-address={address.address}>
      <TableCell className={td}>
        <CellInput
          ariaLabel="Address"
          testId="ipam-address"
          mono
          value={address.address}
          check={(v) => checkAddress(network, v, address.id)}
          onCommit={(v) => s().updateAddress(address.id, { address: normalizeIp(v) ?? v.trim() })}
        />
      </TableCell>
      <TableCell className={td}>
        <PickSelect
          ariaLabel="Device"
          testId="ipam-device"
          value={address.deviceId}
          options={deviceOptions(devices)}
          onChange={(deviceId) => s().updateAddress(address.id, { deviceId })}
        />
      </TableCell>
      <TableCell className={td}>
        <PickSelect
          ariaLabel="Port"
          testId="ipam-port"
          value={address.portId}
          disabled={!address.deviceId}
          options={portOptions(devices, address.deviceId)}
          onChange={(portId) => s().updateAddress(address.id, { portId })}
        />
      </TableCell>
      <TableCell className={td}>
        <CellInput
          ariaLabel="DNS name"
          testId="ipam-dns"
          value={address.dnsName ?? ""}
          onCommit={(v) => s().updateAddress(address.id, { dnsName: v.trim() })}
        />
      </TableCell>
      <TableCell className={td}>
        <PickSelect
          ariaLabel="Status"
          testId="ipam-status"
          value={address.status}
          options={STATUS_OPTIONS}
          onChange={(status) =>
            s().updateAddress(address.id, { status: status as IpAddress["status"] })
          }
        />
      </TableCell>
      <TableCell className={td}>
        <CellInput
          ariaLabel="Description"
          testId="ipam-description"
          value={address.description ?? ""}
          onCommit={(v) => s().updateAddress(address.id, { description: v.trim() })}
        />
      </TableCell>
      <TableCell className={td}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Delete address"
          data-testid="ipam-delete-address"
          onClick={() => s().removeAddresses([address.id])}
        >
          <Trash2 aria-hidden />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function AddAddressRow({ network, devices }: { network: Network; devices: readonly Device[] }) {
  const [draft, setDraft] = useState<AddressDraft>(EMPTY_ADDRESS);
  const patch = (p: Partial<AddressDraft>) => setDraft((d) => ({ ...d, ...p }));
  const issue = draft.address.trim() ? checkAddress(network, draft.address) : undefined;
  const canAdd = draft.address.trim() !== "" && issue?.level !== "error";

  const add = (overrides: Partial<AddressDraft> = {}) => {
    const d = { ...draft, ...overrides };
    if (checkAddress(network, d.address)?.level === "error" || !d.address.trim()) return;
    const value: Omit<IpAddress, "id"> = { address: normalizeIp(d.address) ?? d.address.trim() };
    if (d.deviceId) value.deviceId = d.deviceId;
    if (d.deviceId && d.portId) value.portId = d.portId;
    if (d.dnsName.trim()) value.dnsName = d.dnsName.trim();
    if (d.status) value.status = d.status as IpAddress["status"];
    if (d.description.trim()) value.description = d.description.trim();
    editorStore.getState().addAddress(network.id, value);
    setDraft(EMPTY_ADDRESS);
  };

  const nextFree = () => {
    const free = nextFreeAddress(network);
    if (!free) toast.error("No free address left (set an IPv4 or IPv6 CIDR first).");
    else patch({ address: free });
  };

  return (
    <TableRow data-testid="ipam-add-row" className="bg-muted/30">
      <TableCell className={td}>
        <div className="flex items-center gap-1">
          <CellInput
            ariaLabel="New address"
            testId="ipam-new-address"
            live
            mono
            placeholder="10.0.20.10"
            value={draft.address}
            check={(v) => (v.trim() ? checkAddress(network, v) : undefined)}
            onCommit={(v) => patch({ address: v })}
            onEnter={(v) => add({ address: v })}
          />
          <Button
            variant="outline"
            size="icon-sm"
            title="Fill in the first free address of this network"
            aria-label="Next free address"
            data-testid="ipam-next-free"
            onClick={nextFree}
          >
            <Wand2 aria-hidden />
          </Button>
        </div>
      </TableCell>
      <TableCell className={td}>
        <PickSelect
          ariaLabel="New address device"
          testId="ipam-new-device"
          value={draft.deviceId}
          options={deviceOptions(devices)}
          onChange={(deviceId) => patch({ deviceId, portId: undefined })}
        />
      </TableCell>
      <TableCell className={td}>
        <PickSelect
          ariaLabel="New address port"
          testId="ipam-new-port"
          value={draft.portId}
          disabled={!draft.deviceId}
          options={portOptions(devices, draft.deviceId)}
          onChange={(portId) => patch({ portId })}
        />
      </TableCell>
      <TableCell className={td}>
        <CellInput
          ariaLabel="New address DNS name"
          testId="ipam-new-dns"
          live
          value={draft.dnsName}
          onCommit={(v) => patch({ dnsName: v })}
          onEnter={(v) => add({ dnsName: v })}
        />
      </TableCell>
      <TableCell className={td}>
        <PickSelect
          ariaLabel="New address status"
          testId="ipam-new-status"
          value={draft.status}
          options={STATUS_OPTIONS}
          onChange={(status) => patch({ status })}
        />
      </TableCell>
      <TableCell className={td}>
        <CellInput
          ariaLabel="New address description"
          testId="ipam-new-description"
          live
          value={draft.description}
          onCommit={(v) => patch({ description: v })}
          onEnter={(v) => add({ description: v })}
        />
      </TableCell>
      <TableCell className={td}>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Add address"
          data-testid="ipam-add-address"
          disabled={!canAdd}
          title={issue?.message ?? "Add address"}
          onClick={() => add()}
        >
          <Plus aria-hidden />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function AddressesTab({ network, devices }: { network: Network; devices: readonly Device[] }) {
  const sorted = useMemo(
    () => [...(network.addresses ?? [])].sort((a, b) => compareIp(a.address, b.address)),
    [network.addresses],
  );
  return (
    <Table data-testid="ipam-addresses" className="text-xs">
      <TableHeader>
        <TableRow>
          <TableHead className={cn(th, "w-40")}>Address</TableHead>
          <TableHead className={cn(th, "w-36")}>Device</TableHead>
          <TableHead className={cn(th, "w-28")}>Port</TableHead>
          <TableHead className={cn(th, "w-36")}>DNS name</TableHead>
          <TableHead className={cn(th, "w-28")}>Status</TableHead>
          <TableHead className={th}>Description</TableHead>
          <TableHead className={cn(th, "w-10")}>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map((a) => (
          <AddressRow key={a.id} network={network} address={a} devices={devices} />
        ))}
        <AddAddressRow network={network} devices={devices} />
      </TableBody>
    </Table>
  );
}

// --- ranges --------------------------------------------------------------------------------------

function RangeRow({ network, range }: { network: Network; range: IpRange }) {
  const s = () => editorStore.getState();
  const size = rangeSize(range);
  return (
    <TableRow data-testid="ipam-range-row">
      <TableCell className={td}>
        <CellInput
          ariaLabel="Range start"
          testId="ipam-range-start"
          mono
          value={range.start}
          check={(v) => checkRange(network, v, range.end)}
          onCommit={(v) => s().updateRange(range.id, { start: normalizeIp(v) ?? v.trim() })}
        />
      </TableCell>
      <TableCell className={td}>
        <CellInput
          ariaLabel="Range end"
          testId="ipam-range-end"
          mono
          value={range.end}
          check={(v) => checkRange(network, range.start, v)}
          onCommit={(v) => s().updateRange(range.id, { end: normalizeIp(v) ?? v.trim() })}
        />
      </TableCell>
      <TableCell className={td}>
        <PickSelect
          ariaLabel="Purpose"
          testId="ipam-range-purpose"
          value={range.purpose}
          options={PURPOSE_OPTIONS}
          onChange={(purpose) => {
            if (purpose) s().updateRange(range.id, { purpose: purpose as IpRange["purpose"] });
          }}
          noneLabel={range.purpose}
        />
      </TableCell>
      <TableCell className={cn(td, "tabular-nums")} data-testid="ipam-range-size">
        {size === undefined ? "–" : size.toString()}
      </TableCell>
      <TableCell className={td}>
        <CellInput
          ariaLabel="Description"
          testId="ipam-range-description"
          value={range.description ?? ""}
          onCommit={(v) => s().updateRange(range.id, { description: v.trim() })}
        />
      </TableCell>
      <TableCell className={td}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Delete range"
          data-testid="ipam-delete-range"
          onClick={() => s().removeRanges([range.id])}
        >
          <Trash2 aria-hidden />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function AddRangeRow({ network }: { network: Network }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [purpose, setPurpose] = useState<string>("dhcp");
  const [description, setDescription] = useState("");
  const issue = start.trim() || end.trim() ? checkRange(network, start, end) : undefined;
  const canAdd = start.trim() !== "" && end.trim() !== "" && issue?.level !== "error";
  const add = (overrides: { end?: string; description?: string } = {}) => {
    const e = overrides.end ?? end;
    const desc = overrides.description ?? description;
    if (!start.trim() || !e.trim() || checkRange(network, start, e)?.level === "error") return;
    const value: Omit<IpRange, "id"> = {
      start: normalizeIp(start) ?? start.trim(),
      end: normalizeIp(e) ?? e.trim(),
      purpose: purpose as IpRange["purpose"],
    };
    if (desc.trim()) value.description = desc.trim();
    editorStore.getState().addRange(network.id, value);
    setStart("");
    setEnd("");
    setDescription("");
  };
  return (
    <TableRow data-testid="ipam-range-add-row" className="bg-muted/30">
      <TableCell className={td}>
        <CellInput
          ariaLabel="New range start"
          testId="ipam-new-range-start"
          live
          mono
          placeholder="10.0.20.100"
          value={start}
          onCommit={setStart}
          check={(v) => (v.trim() ? checkRange(network, v, end || v) : undefined)}
        />
      </TableCell>
      <TableCell className={td}>
        <CellInput
          ariaLabel="New range end"
          testId="ipam-new-range-end"
          live
          mono
          placeholder="10.0.20.200"
          value={end}
          onCommit={setEnd}
          onEnter={(v) => add({ end: v })}
        />
      </TableCell>
      <TableCell className={td}>
        <PickSelect
          ariaLabel="New range purpose"
          testId="ipam-new-range-purpose"
          value={purpose}
          options={PURPOSE_OPTIONS}
          noneLabel="dhcp"
          onChange={(p) => setPurpose(p ?? "dhcp")}
        />
      </TableCell>
      <TableCell className={td} />
      <TableCell className={td}>
        <CellInput
          ariaLabel="New range description"
          testId="ipam-new-range-description"
          live
          value={description}
          onCommit={setDescription}
          onEnter={(v) => add({ description: v })}
        />
      </TableCell>
      <TableCell className={td}>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Add range"
          data-testid="ipam-add-range"
          disabled={!canAdd}
          title={issue?.message ?? "Add range"}
          onClick={() => add()}
        >
          <Plus aria-hidden />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function RangesTab({ network }: { network: Network }) {
  const sorted = useMemo(
    () => [...(network.ranges ?? [])].sort((a, b) => compareIp(a.start, b.start)),
    [network.ranges],
  );
  return (
    <Table data-testid="ipam-ranges" className="text-xs">
      <TableHeader>
        <TableRow>
          <TableHead className={cn(th, "w-40")}>Start</TableHead>
          <TableHead className={cn(th, "w-40")}>End</TableHead>
          <TableHead className={cn(th, "w-28")}>Purpose</TableHead>
          <TableHead className={cn(th, "w-20")}>Size</TableHead>
          <TableHead className={th}>Description</TableHead>
          <TableHead className={cn(th, "w-10")}>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map((r) => (
          <RangeRow key={r.id} network={network} range={r} />
        ))}
        <AddRangeRow network={network} />
      </TableBody>
    </Table>
  );
}

/** IPAM of one network: utilization plus the Addresses and Ranges tabs. */
export function IpamPanel({ network, devices }: { network: Network; devices: readonly Device[] }) {
  const [tab, setTab] = useState("addresses");
  return (
    <div className="space-y-3" data-testid="ipam-panel">
      <UtilizationBar network={network} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="addresses" data-testid="ipam-tab-addresses">
            Addresses
            <span className="text-xs text-muted-foreground">{network.addresses?.length ?? 0}</span>
          </TabsTrigger>
          <TabsTrigger value="ranges" data-testid="ipam-tab-ranges">
            Ranges
            <span className="text-xs text-muted-foreground">{network.ranges?.length ?? 0}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="addresses">
          <AddressesTab network={network} devices={devices} />
        </TabsContent>
        <TabsContent value="ranges">
          <RangesTab network={network} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
