import type {
  Connector,
  Device,
  DeviceType,
  IpAddress,
  Link,
  LogicalLink,
  NetstackDocument,
  Network,
  Port,
} from "@netstack/format";
import { instantiateTemplate } from "./instantiate";

/** The parts of a document that refer to ports. */
export type ModelChangeRefs = Pick<NetstackDocument, "links" | "logicalLinks" | "networks">;

/** Port family: ports of one family can replace each other. */
export type PortFamily = "rj45" | "sfp" | "wireless" | "console" | `other:${string}`;

/** rj45; sfp* and qsfp*; wireless; rj45-console and usb-*; every other connector is its own family. */
export function portFamily(connector: Connector): PortFamily {
  if (connector === "rj45") return "rj45";
  if (connector.startsWith("sfp") || connector.startsWith("qsfp")) return "sfp";
  if (connector === "wireless") return "wireless";
  if (connector === "rj45-console" || connector.startsWith("usb-")) return "console";
  return `other:${connector}`;
}

/**
 * Port ids in faceplate order: groups in order, each group's `portIds` in order, then ports that
 * are in no group (array order).
 */
function faceplateOrder(ports: readonly Port[], groups: readonly { portIds: string[] }[]): Port[] {
  const byId = new Map(ports.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const out: Port[] = [];
  for (const g of groups) {
    for (const id of g.portIds) {
      const port = byId.get(id);
      if (port && !seen.has(id)) {
        seen.add(id);
        out.push(port);
      }
    }
  }
  for (const p of ports) if (!seen.has(p.id)) out.push(p);
  return out;
}

/** Overrides of the mapping: old port id to a new template port index, or null to remove the port. */
export type ModelChangeOverrides = Readonly<Record<string, number | null>>;

export interface ModelChangeEffects {
  /** Cables on ports without a target (deleted). */
  removedLinkIds: string[];
  /** Logical-link endpoints that lose their `portId`. */
  endpoints: { logicalLinkId: string; endpointIndex: number }[];
  /** IPAM addresses that lose their `portId`. */
  addresses: { networkId: string; addressId: string }[];
}

export interface ModelChangePlan {
  /** Old port id to index in `template.ports`, or null when the port has no target. Has every old port. */
  mapping: Record<string, number | null>;
  effects: ModelChangeEffects;
  /** Old port ids that a link, a logical endpoint or an IP address refers to. */
  usedPortIds: string[];
}

export type ModelChangeError =
  | { error: "duplicate-target"; targetIndex: number; portIds: string[] }
  | { error: "unknown-port"; portId: string }
  | { error: "unknown-target"; portId: string; targetIndex: number };

export type ModelChangePlanResult =
  | ({ ok: true } & ModelChangePlan)
  | ({ ok: false } & ModelChangeError);

/** Ports of `device` that links, logical endpoints or IP addresses refer to. */
export function usedPortIdsOf(device: Device, refs: ModelChangeRefs): Set<string> {
  const used = new Set<string>();
  for (const l of refs.links) {
    if (l.a.deviceId === device.id) used.add(l.a.portId);
    if (l.b.deviceId === device.id) used.add(l.b.portId);
  }
  for (const ll of refs.logicalLinks) {
    for (const e of ll.endpoints) {
      if (e.deviceId === device.id && e.portId !== undefined) used.add(e.portId);
    }
  }
  for (const n of refs.networks) {
    for (const a of n.addresses ?? []) {
      if (a.deviceId === device.id && a.portId !== undefined) used.add(a.portId);
    }
  }
  return used;
}

/**
 * Maps the ports of `device` onto the ports of `template`.
 * Pass 1: same name (case-insensitive) in the same family. Pass 2: the rest by faceplate order
 * inside each family. `overrides` win over both passes. Two old ports cannot map to one new port.
 */
export function planModelChange(
  device: Device,
  template: DeviceType,
  refs: ModelChangeRefs,
  overrides: ModelChangeOverrides = {},
): ModelChangePlanResult {
  const oldPorts = faceplateOrder(device.ports, device.portGroups);
  const newPorts = faceplateOrder(template.ports, template.portGroups);
  const newIndex = new Map(template.ports.map((p, i) => [p.id, i]));

  const mapping: Record<string, number | null> = {};
  const owner = new Map<number, string>(); // new index -> old port id
  const fixed = new Set<string>();
  const oldIds = new Set(device.ports.map((p) => p.id));

  for (const [portId, target] of Object.entries(overrides)) {
    if (!oldIds.has(portId)) return { ok: false, error: "unknown-port", portId };
    if (target !== null) {
      if (!Number.isInteger(target) || target < 0 || target >= template.ports.length) {
        return { ok: false, error: "unknown-target", portId, targetIndex: target };
      }
      const other = owner.get(target);
      if (other !== undefined) {
        return {
          ok: false,
          error: "duplicate-target",
          targetIndex: target,
          portIds: [other, portId],
        };
      }
      owner.set(target, portId);
    }
    mapping[portId] = target;
    fixed.add(portId);
  }

  const freeOld = oldPorts.filter((p) => !fixed.has(p.id));
  const freeNew = newPorts.filter((p) => !owner.has(newIndex.get(p.id) as number));

  // Pass 1: same name and family.
  const pending: Port[] = [];
  const takenNew = new Set<string>();
  for (const old of freeOld) {
    const family = portFamily(old.connector);
    const name = old.name.toLowerCase();
    const match = freeNew.find(
      (p) =>
        !takenNew.has(p.id) && portFamily(p.connector) === family && p.name.toLowerCase() === name,
    );
    if (match) {
      takenNew.add(match.id);
      mapping[old.id] = newIndex.get(match.id) as number;
    } else pending.push(old);
  }
  // Pass 2: faceplate order inside the family.
  const remainingNew = freeNew.filter((p) => !takenNew.has(p.id));
  for (const old of pending) {
    const family = portFamily(old.connector);
    const match = remainingNew.find(
      (p) => !takenNew.has(p.id) && portFamily(p.connector) === family,
    );
    if (match) {
      takenNew.add(match.id);
      mapping[old.id] = newIndex.get(match.id) as number;
    } else mapping[old.id] = null;
  }

  const lost = (portId: string) => mapping[portId] === null || mapping[portId] === undefined;
  const effects: ModelChangeEffects = { removedLinkIds: [], endpoints: [], addresses: [] };
  for (const l of refs.links) {
    const touches = [l.a, l.b].some((r) => r.deviceId === device.id && lost(r.portId));
    if (touches) effects.removedLinkIds.push(l.id);
  }
  for (const ll of refs.logicalLinks) {
    ll.endpoints.forEach((e, endpointIndex) => {
      if (e.deviceId === device.id && e.portId !== undefined && lost(e.portId)) {
        effects.endpoints.push({ logicalLinkId: ll.id, endpointIndex });
      }
    });
  }
  for (const n of refs.networks) {
    for (const a of n.addresses ?? []) {
      if (a.deviceId === device.id && a.portId !== undefined && lost(a.portId)) {
        effects.addresses.push({ networkId: n.id, addressId: a.id });
      }
    }
  }
  const used = usedPortIdsOf(device, refs);
  const usedPortIds = oldPorts.filter((p) => used.has(p.id)).map((p) => p.id);
  return { ok: true, mapping, effects, usedPortIds };
}

export interface ApplyModelChangeOptions {
  /** Id generator for new ports (defaults to crypto.randomUUID). Ids of old ports are skipped. */
  newId?: () => string;
}

export interface ModelChangeResult {
  plan: ModelChangePlan;
  device: Device;
  links: Link[];
  logicalLinks: LogicalLink[];
  networks: Network[];
}

export type ApplyModelChangeResult =
  | ({ ok: true } & ModelChangeResult)
  | ({ ok: false } & ModelChangeError);

const REPLACED_FIELDS = [
  "category",
  "vendor",
  "model",
  "partNumber",
  "formFactor",
  "capabilities",
  "catalogRef",
  "tags",
] as const;

/** Per-port values the user owns; they move to the new port. */
const KEPT_PORT_FIELDS = ["label", "description", "vlan", "enabled", "module"] as const;

/**
 * Builds the device of the new model and the updated references. Does not change its inputs.
 * Mapped new ports take the id of their old port, so cables and endpoints stay valid; the rest of
 * the references to removed ports are deleted or lose their `portId`.
 */
export function applyModelChange(
  device: Device,
  template: DeviceType,
  refs: ModelChangeRefs,
  overrides: ModelChangeOverrides = {},
  options: ApplyModelChangeOptions = {},
): ApplyModelChangeResult {
  const planned = planModelChange(device, template, refs, overrides);
  if (!planned.ok) return planned;
  const { ok: _ok, ...plan } = planned;

  const baseId = options.newId ?? (() => crypto.randomUUID());
  const oldIds = new Set(device.ports.map((p) => p.id));
  const newId = () => {
    let id = baseId();
    while (oldIds.has(id)) id = baseId();
    return id;
  };
  const fresh = instantiateTemplate(template, { newId, name: device.name });

  // Rename mapped ports to the old id; the new template index of port i is i.
  const oldById = new Map(device.ports.map((p) => [p.id, p]));
  const targetOwner = new Map<number, string>();
  for (const [oldId, target] of Object.entries(plan.mapping)) {
    if (target !== null) targetOwner.set(target, oldId);
  }
  const idMap = new Map<string, string>();
  const ports = fresh.ports.map((port, index) => {
    const oldId = targetOwner.get(index);
    if (oldId === undefined) return port;
    idMap.set(port.id, oldId);
    const old = oldById.get(oldId) as Port;
    const next: Port = { ...port, id: oldId };
    for (const key of KEPT_PORT_FIELDS) {
      if (old[key] !== undefined) (next as unknown as Record<string, unknown>)[key] = old[key];
    }
    return next;
  });
  const portGroups = fresh.portGroups.map((g) => ({
    ...g,
    portIds: g.portIds.map((id) => idMap.get(id) ?? id),
  }));

  const next: Device = { ...device, ports, portGroups };
  for (const key of REPLACED_FIELDS) {
    if (fresh[key] === undefined) delete next[key];
    else (next as unknown as Record<string, unknown>)[key] = fresh[key];
  }
  if (device.rack) {
    const before = device.formFactor?.rackUnits ?? 1;
    const after = fresh.formFactor?.rackUnits ?? 1;
    if (before !== after) next.rack = { ...device.rack, uHeight: after };
  }

  const removed = new Set(plan.effects.removedLinkIds);
  const links = removed.size === 0 ? refs.links : refs.links.filter((l) => !removed.has(l.id));
  const lostEndpoints = new Set(
    plan.effects.endpoints.map((e) => `${e.logicalLinkId}#${e.endpointIndex}`),
  );
  const logicalLinks = refs.logicalLinks.map((ll) => {
    const members = ll.memberLinkIds?.filter((id) => !removed.has(id));
    const membersChanged = members !== undefined && members.length !== ll.memberLinkIds?.length;
    const endpointsChanged = ll.endpoints.some((_, i) => lostEndpoints.has(`${ll.id}#${i}`));
    if (!membersChanged && !endpointsChanged) return ll;
    const copy: LogicalLink = { ...ll };
    if (endpointsChanged) {
      copy.endpoints = ll.endpoints.map((e, i) => {
        if (!lostEndpoints.has(`${ll.id}#${i}`)) return e;
        const { portId: _p, ...rest } = e;
        return rest;
      }) as LogicalLink["endpoints"];
    }
    if (membersChanged) {
      if (members.length > 0) copy.memberLinkIds = members;
      else delete copy.memberLinkIds;
    }
    return copy;
  });
  const lostAddresses = new Set(plan.effects.addresses.map((a) => `${a.networkId}#${a.addressId}`));
  const networks =
    lostAddresses.size === 0
      ? refs.networks
      : refs.networks.map((n) => {
          if (!n.addresses?.some((a) => lostAddresses.has(`${n.id}#${a.id}`))) return n;
          return {
            ...n,
            addresses: n.addresses.map((a): IpAddress => {
              if (!lostAddresses.has(`${n.id}#${a.id}`)) return a;
              const { portId: _p, ...rest } = a;
              return rest;
            }),
          };
        });

  return { ok: true, plan, device: next, links, logicalLinks, networks };
}
