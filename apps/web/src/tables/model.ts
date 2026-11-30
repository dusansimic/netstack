import type { Device, Group, Link, NetstackDocument, Network, Port } from "@netstack/format";

/** A cell: typed value used for sorting and CSV (numbers stay numbers). */
export type Cell = string | number | undefined;

/** Entities a row stands for; the same shape as the editor selection. */
export interface RowEntity {
  deviceIds?: string[];
  linkIds?: string[];
  logicalLinkIds?: string[];
  groupIds?: string[];
}

export interface TableRow {
  /** Unique within its table. */
  key: string;
  /** What selecting the row selects. */
  entity: RowEntity;
  cells: Readonly<Record<string, Cell>>;
}

export interface Column {
  id: string;
  header: string;
  /** Typed value (sorting, CSV). */
  value: (row: TableRow) => Cell;
  /** Displayed text and filter haystack. */
  text: (row: TableRow) => string;
  /** Right-aligned numeric column. */
  numeric?: boolean;
  /** Preferred width in px. */
  width?: number;
}

/** A tab of the tables view. */
export interface TableDef {
  id: string;
  label: string;
  columns: readonly Column[];
  rows: readonly TableRow[];
}

export type SortDirection = "asc" | "desc";
export interface SortState {
  columnId: string;
  direction: SortDirection;
}

const cellText = (v: Cell): string => (v === undefined ? "" : String(v));

function column(
  id: string,
  header: string,
  opts: { numeric?: boolean; width?: number; text?: (row: TableRow) => string } = {},
): Column {
  const value = (row: TableRow) => row.cells[id];
  return {
    id,
    header,
    value,
    text: opts.text ?? ((row) => cellText(value(row))),
    ...(opts.numeric ? { numeric: true } : {}),
    ...(opts.width ? { width: opts.width } : {}),
  };
}

const empty = <T>(v: T | null | undefined | "" | readonly never[]): T | undefined =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0)
    ? undefined
    : (v as T);

/** "1G", "100M", "2.5G". */
export function formatSpeed(mbps: number): string {
  if (mbps >= 1000) return `${Number((mbps / 1000).toFixed(3))}G`;
  return `${mbps}M`;
}

/** "Site / Building / Room" path of a group (outermost first); cycle safe. */
export function groupPath(groups: ReadonlyMap<string, Group>, groupId: string | undefined): string {
  const names: string[] = [];
  const seen = new Set<string>();
  let current = groupId ? groups.get(groupId) : undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    names.unshift(current.name);
    current = current.parentId ? groups.get(current.parentId) : undefined;
  }
  return names.join(" / ");
}

/** "U12–U13 front" (or "U12 front" for one unit). */
export function rackPosition(rack: Device["rack"]): string {
  if (!rack) return "";
  const end = rack.uStart + Math.max(1, rack.uHeight) - 1;
  const span = end > rack.uStart ? `U${rack.uStart}–U${end}` : `U${rack.uStart}`;
  return `${span} ${rack.face}`;
}

function poeText(port: Port): string {
  const poe = port.poe;
  if (!poe) return "";
  return [poe.role.toUpperCase(), poe.standard, poe.budgetW === undefined ? "" : `${poe.budgetW} W`]
    .filter(Boolean)
    .join(" ");
}

interface Lookup {
  devices: Map<string, Device>;
  groups: Map<string, Group>;
  networks: Map<string, Network>;
  /** "deviceId\0portId" -> the link using that port */
  linkAt: Map<string, Link>;
}

const portKey = (deviceId: string, portId: string) => `${deviceId}\0${portId}`;

function lookup(doc: NetstackDocument): Lookup {
  const linkAt = new Map<string, Link>();
  for (const l of doc.links) {
    linkAt.set(portKey(l.a.deviceId, l.a.portId), l);
    linkAt.set(portKey(l.b.deviceId, l.b.portId), l);
  }
  return {
    devices: new Map(doc.devices.map((d) => [d.id, d])),
    groups: new Map(doc.groups.map((g) => [g.id, g])),
    networks: new Map((doc.networks ?? []).map((n) => [n.id, n])),
    linkAt,
  };
}

const portName = (device: Device | undefined, portId: string) =>
  device?.ports.find((p) => p.id === portId)?.name ?? portId;

/** "device:port" label of the far end of `link` seen from `deviceId`:`portId`. */
function peerLabel(
  link: Link | undefined,
  deviceId: string,
  portId: string,
  lk: Lookup,
): string | undefined {
  if (!link) return undefined;
  const aSide = link.a.deviceId === deviceId && link.a.portId === portId;
  const far = aSide ? link.b : link.a;
  const device = lk.devices.get(far.deviceId);
  return `${device?.name ?? far.deviceId}:${portName(device, far.portId)}`;
}

/** The group a device sits in, following its host when it has no placement of its own. */
function locationGroupId(device: Device, lk: Lookup): string | undefined {
  const seen = new Set<string>();
  let current: Device | undefined = device;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const id = current.rack?.groupId ?? current.groupId;
    if (id) return id;
    current = current.hostId ? lk.devices.get(current.hostId) : undefined;
  }
  return undefined;
}

const DEVICE_COLUMNS: readonly Column[] = [
  column("name", "Name", { width: 180 }),
  column("category", "Category", { width: 120 }),
  column("vendor", "Vendor", { width: 120 }),
  column("model", "Model", { width: 140 }),
  column("hostname", "Hostname", { width: 140 }),
  column("mgmtIpv4", "Mgmt IPv4", { width: 120 }),
  column("mgmtIpv6", "Mgmt IPv6", { width: 160 }),
  column("location", "Location", { width: 220 }),
  column("rack", "Rack position", { width: 130 }),
  column("host", "Host", { width: 140 }),
  column("ports", "Ports", { numeric: true, width: 70 }),
  column("linkedPorts", "Linked ports", { numeric: true, width: 100 }),
  column("serial", "Serial", { width: 130 }),
  column("assetTag", "Asset tag", { width: 110 }),
  column("tags", "Tags", { width: 160 }),
];

function deviceRows(doc: NetstackDocument, lk: Lookup): TableRow[] {
  return doc.devices.map((d) => {
    const linked = d.ports.reduce((n, p) => n + (lk.linkAt.has(portKey(d.id, p.id)) ? 1 : 0), 0);
    return {
      key: d.id,
      entity: { deviceIds: [d.id] },
      cells: {
        name: d.name,
        category: d.category,
        vendor: d.vendor,
        model: d.model,
        hostname: d.hostname,
        mgmtIpv4: d.mgmt?.ipv4,
        mgmtIpv6: d.mgmt?.ipv6,
        location: empty(groupPath(lk.groups, locationGroupId(d, lk))),
        rack: empty(rackPosition(d.rack)),
        host: d.hostId ? (lk.devices.get(d.hostId)?.name ?? d.hostId) : undefined,
        ports: d.ports.length,
        linkedPorts: linked,
        serial: d.serial,
        assetTag: d.assetTag,
        tags: empty(d.tags?.join(", ")),
      },
    };
  });
}

const CABLE_COLUMNS: readonly Column[] = [
  column("label", "Cable label", { width: 130 }),
  column("aDevice", "A device", { width: 170 }),
  column("aPort", "A port", { width: 90 }),
  column("bDevice", "B device", { width: 170 }),
  column("bPort", "B port", { width: 90 }),
  column("medium", "Medium", { width: 110 }),
  column("category", "Category", { width: 100 }),
  column("lengthM", "Length (m)", { numeric: true, width: 100 }),
  column("color", "Color", { width: 90 }),
  column("speedMbps", "Negotiated speed (Mbps)", { numeric: true, width: 170 }),
  column("notes", "Notes", { width: 220 }),
];

function cableRows(doc: NetstackDocument, lk: Lookup): TableRow[] {
  return doc.links.map((l) => {
    const a = lk.devices.get(l.a.deviceId);
    const b = lk.devices.get(l.b.deviceId);
    return {
      key: l.id,
      entity: { linkIds: [l.id] },
      cells: {
        label: l.cable?.label,
        aDevice: a?.name ?? l.a.deviceId,
        aPort: portName(a, l.a.portId),
        bDevice: b?.name ?? l.b.deviceId,
        bPort: portName(b, l.b.portId),
        medium: l.cable?.medium,
        category: l.cable?.category,
        lengthM: l.cable?.lengthM,
        color: l.cable?.color,
        speedMbps: l.negotiatedSpeedMbps,
        notes: l.notes,
      },
    };
  });
}

const PORT_COLUMNS: readonly Column[] = [
  column("device", "Device", { width: 170 }),
  column("port", "Port", { width: 90 }),
  column("label", "Label", { width: 130 }),
  column("connector", "Connector", { width: 110 }),
  column("medium", "Medium", { width: 100 }),
  column("speeds", "Speeds", { width: 140 }),
  column("poe", "PoE", { width: 130 }),
  column("role", "Role", { width: 100 }),
  column("enabled", "Enabled", { width: 80 }),
  column("linkedTo", "Linked to", { width: 200 }),
  column("untagged", "Untagged VLAN", { width: 150 }),
  column("tagged", "Tagged VLANs", { width: 200 }),
];

/** "lan (20)": network name and VLAN id; the raw id when the network is gone. */
export function networkLabel(network: Network | undefined, id: string): string {
  if (!network) return id;
  return network.vlanId === undefined ? network.name : `${network.name} (${network.vlanId})`;
}

function portRows(doc: NetstackDocument, lk: Lookup): TableRow[] {
  const rows: TableRow[] = [];
  const net = (id: string) => networkLabel(lk.networks.get(id), id);
  for (const d of doc.devices) {
    for (const p of d.ports) {
      rows.push({
        key: `${d.id}:${p.id}`,
        entity: { deviceIds: [d.id] },
        cells: {
          device: d.name,
          port: p.name,
          label: p.label,
          connector: p.connector,
          medium: p.medium,
          speeds: empty(p.speedsMbps?.map(formatSpeed).join(", ")),
          poe: empty(poeText(p)),
          role: p.role,
          enabled: p.enabled === false ? "no" : "yes",
          linkedTo: peerLabel(lk.linkAt.get(portKey(d.id, p.id)), d.id, p.id, lk),
          untagged: p.vlan?.untaggedNetworkId ? net(p.vlan.untaggedNetworkId) : undefined,
          tagged: empty(p.vlan?.taggedNetworkIds?.map(net).join(", ")),
        },
      });
    }
  }
  return rows;
}

const cache = new WeakMap<NetstackDocument, TableDef[]>();

/** All tabs of the tables view for `doc` (memoized per document object). */
export function buildTables(doc: NetstackDocument): TableDef[] {
  const cached = cache.get(doc);
  if (cached) return cached;
  const lk = lookup(doc);
  const tables: TableDef[] = [
    { id: "devices", label: "Devices", columns: DEVICE_COLUMNS, rows: deviceRows(doc, lk) },
    { id: "cables", label: "Cables", columns: CABLE_COLUMNS, rows: cableRows(doc, lk) },
    { id: "ports", label: "Ports", columns: PORT_COLUMNS, rows: portRows(doc, lk) },
  ];
  cache.set(doc, tables);
  return tables;
}

export const TABLE_IDS = ["devices", "cables", "ports"] as const;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

const isEmptyCell = (v: Cell) => v === undefined || v === "";

/** Numeric-aware comparison of two cell values (numbers numerically, text via a natural collator). */
export function compareCells(a: Cell, b: Cell): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(cellText(a), cellText(b));
}

/** Stable sort; empty cells are always last, whatever the direction. `sort` null: unchanged order. */
export function sortRows(
  rows: readonly TableRow[],
  columns: readonly Column[],
  sort: SortState | null,
): TableRow[] {
  const col = sort && columns.find((c) => c.id === sort.columnId);
  if (!sort || !col) return [...rows];
  const sign = sort.direction === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: col.value(row) }))
    .sort((x, y) => {
      const ex = isEmptyCell(x.value);
      const ey = isEmptyCell(y.value);
      if (ex || ey) return ex === ey ? x.index - y.index : ex ? 1 : -1;
      return sign * compareCells(x.value, y.value) || x.index - y.index;
    })
    .map((x) => x.row);
}

/** Case-insensitive substring filter over the text of every column. */
export function filterRows(
  rows: readonly TableRow[],
  columns: readonly Column[],
  query: string,
): TableRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((row) => columns.some((c) => c.text(row).toLowerCase().includes(q)));
}

/** Rows as shown: filtered, then sorted. */
export function viewRows(table: TableDef, query: string, sort: SortState | null): TableRow[] {
  return sortRows(filterRows(table.rows, table.columns, query), table.columns, sort);
}

/** Header click cycle: none -> asc -> desc -> none. */
export function nextSort(current: SortState | null, columnId: string): SortState | null {
  if (current?.columnId !== columnId) return { columnId, direction: "asc" };
  return current.direction === "asc" ? { columnId, direction: "desc" } : null;
}
