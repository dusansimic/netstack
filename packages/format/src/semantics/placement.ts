import type { Device } from "../generated/types";
import { ipInCidr, normalizeIp } from "../ip";
import type { Problem } from "../problems";
import type { Ctx } from "./context";
import { problem } from "./rules";

/** SEM105: rack overlaps and rack height overflow. */
export function rackProblems(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  const byFace = new Map<string, { index: number; device: Device; start: number; end: number }[]>();
  ctx.doc.devices.forEach((device, index) => {
    const r = device.rack;
    if (!r) return;
    const start = r.uStart;
    const end = r.uStart + r.uHeight - 1;
    const rack = ctx.groups.get(r.groupId)?.group;
    if (rack?.heightU !== undefined && end > rack.heightU) {
      out.push(
        problem(
          "SEM105",
          `Device "${device.name}" occupies U${start}-U${end} but rack "${rack.name}" is only ${rack.heightU}U high`,
          `/devices/${index}/rack`,
          [device.id, rack.id],
        ),
      );
    }
    const key = `${r.groupId}\u0000${r.face}`;
    const list = byFace.get(key) ?? [];
    list.push({ index, device, start, end });
    byFace.set(key, list);
  });
  for (const [key, list] of byFace) {
    const rackId = key.split("\u0000")[0] ?? "";
    const rackName = ctx.groups.get(rackId)?.group.name ?? rackId;
    const byStart = [...list].sort((a, b) => a.start - b.start || a.index - b.index);
    byStart.forEach((a, i) => {
      for (let j = i + 1; j < byStart.length; j++) {
        const b = byStart[j];
        if (!b || b.start > a.end) break;
        const [first, second] = a.index < b.index ? [a, b] : [b, a];
        out.push(
          problem(
            "SEM105",
            `Devices "${first.device.name}" (U${first.start}-U${first.end}) and "${second.device.name}" (U${second.start}-U${second.end}) overlap in rack "${rackName}"`,
            `/devices/${second.index}/rack`,
            [first.device.id, second.device.id, rackId],
          ),
        );
      }
    });
  }
  return out;
}

/** SEM106: duplicate management addresses and addresses outside their network. */
export function mgmtProblems(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  // Addresses are compared in canonical form ("2001:db8::1" equals "2001:0DB8:0:0:0:0:0:1");
  // text that does not parse falls back to its trimmed lowercase form.
  const dup = (field: "ipv4" | "ipv6", label: string) => {
    const users = new Map<string, { index: number; device: Device }[]>();
    ctx.doc.devices.forEach((device, index) => {
      const raw = device.mgmt?.[field]?.trim();
      if (!raw) return;
      const v = normalizeIp(raw) ?? raw.toLowerCase();
      const list = users.get(v) ?? [];
      list.push({ index, device });
      users.set(v, list);
    });
    for (const [ip, list] of users) {
      const second = list[1];
      if (!second) continue;
      out.push(
        problem(
          "SEM106",
          `Management ${label} ${ip} is used by ${list.length} devices: ${list.map((u) => `"${u.device.name}"`).join(", ")}`,
          `/devices/${second.index}/mgmt/${field}`,
          list.map((u) => u.device.id),
        ),
      );
    }
  };
  dup("ipv4", "IPv4");
  dup("ipv6", "IPv6");

  ctx.doc.devices.forEach((device, index) => {
    const ip = device.mgmt?.ipv4;
    const netId = device.mgmt?.networkId;
    if (!ip || !netId) return;
    const net = ctx.networks.get(netId);
    if (!net?.ipv4Cidr) return;
    if (ipInCidr(ip, net.ipv4Cidr) === false) {
      out.push(
        problem(
          "SEM106",
          `Management IPv4 ${ip} of "${device.name}" is outside network "${net.name}" (${net.ipv4Cidr})`,
          `/devices/${index}/mgmt/ipv4`,
          [device.id, net.id],
        ),
      );
    }
  });
  return out;
}

/** SEM201: isolated devices and devices missing from every view. */
export function infoProblems(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  const connected = new Set<string>();
  for (const l of ctx.doc.links) {
    connected.add(l.a.deviceId);
    connected.add(l.b.deviceId);
  }
  for (const l of ctx.doc.logicalLinks) for (const e of l.endpoints) connected.add(e.deviceId);
  const hosts = new Set<string>();
  for (const d of ctx.doc.devices) if (d.hostId) hosts.add(d.hostId);
  const placed = new Set<string>();
  for (const v of ctx.doc.views) for (const n of v.nodes) placed.add(n.ref);

  ctx.doc.devices.forEach((d, index) => {
    if (!d.hostId && !connected.has(d.id) && !hosts.has(d.id)) {
      out.push(
        problem("SEM201", `Device "${d.name}" is not connected to anything`, `/devices/${index}`, [
          d.id,
        ]),
      );
    }
    if (!d.hostId && !placed.has(d.id)) {
      out.push(
        problem("SEM201", `Device "${d.name}" does not appear in any view`, `/devices/${index}`, [
          d.id,
        ]),
      );
    }
  });
  return out;
}
