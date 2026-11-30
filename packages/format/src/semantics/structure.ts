import type { Problem } from "../problems";
import { type Ctx, deviceName, portKey, portLabel } from "./context";
import { problem } from "./rules";

/** SEM001: duplicate ids. */
export function duplicateIds(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  const check = (
    ids: readonly string[],
    what: string,
    pathOf: (i: number) => string,
    scope?: string,
  ) => {
    const seen = new Set<string>();
    ids.forEach((id, i) => {
      if (seen.has(id)) {
        out.push(
          problem(
            "SEM001",
            `Duplicate ${what} id "${id}"${scope ? ` in ${scope}` : ""}`,
            pathOf(i),
            [id],
          ),
        );
      }
      seen.add(id);
    });
  };
  const { doc } = ctx;
  check(
    doc.devices.map((d) => d.id),
    "device",
    (i) => `/devices/${i}/id`,
  );
  check(
    doc.links.map((d) => d.id),
    "link",
    (i) => `/links/${i}/id`,
  );
  check(
    doc.logicalLinks.map((d) => d.id),
    "logical link",
    (i) => `/logicalLinks/${i}/id`,
  );
  check(
    doc.groups.map((d) => d.id),
    "group",
    (i) => `/groups/${i}/id`,
  );
  check(
    doc.networks.map((d) => d.id),
    "network",
    (i) => `/networks/${i}/id`,
  );
  // Address and range ids share one namespace across all networks.
  const ipamIds: { id: string; path: string }[] = [];
  doc.networks.forEach((n, ni) => {
    n.addresses?.forEach((a, i) => {
      ipamIds.push({ id: a.id, path: `/networks/${ni}/addresses/${i}/id` });
    });
    n.ranges?.forEach((r, i) => {
      ipamIds.push({ id: r.id, path: `/networks/${ni}/ranges/${i}/id` });
    });
  });
  check(
    ipamIds.map((x) => x.id),
    "IPAM",
    (i) => ipamIds[i]?.path ?? "",
  );
  check(
    doc.views.map((d) => d.id),
    "view",
    (i) => `/views/${i}/id`,
  );
  doc.devices.forEach((d, di) => {
    const scope = `device "${d.name}"`;
    check(
      d.ports.map((p) => p.id),
      "port",
      (i) => `/devices/${di}/ports/${i}/id`,
      scope,
    );
    check(
      d.portGroups.map((p) => p.id),
      "port group",
      (i) => `/devices/${di}/portGroups/${i}/id`,
      scope,
    );
  });
  doc.views.forEach((v, vi) => {
    check(
      v.nodes.map((n) => n.ref),
      "view node ref",
      (i) => `/views/${vi}/nodes/${i}/ref`,
      `view "${v.name}"`,
    );
  });
  return out;
}

/** SEM002: unresolved references. */
export function unresolvedReferences(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  const { doc } = ctx;
  const bad = (message: string, path: string, ids: string[]) =>
    out.push(problem("SEM002", message, path, ids));
  const hasEntity = (id: string) => ctx.devices.has(id) || ctx.groups.has(id);

  const checkEndpoint = (
    ref: { deviceId: string; portId?: string },
    path: string,
    owner: string,
  ) => {
    const dev = ctx.devices.get(ref.deviceId);
    if (!dev) {
      bad(`${owner} references unknown device "${ref.deviceId}"`, `${path}/deviceId`, [
        ref.deviceId,
      ]);
      return;
    }
    if (ref.portId !== undefined && !ctx.ports.get(ref.deviceId)?.has(ref.portId)) {
      bad(
        `${owner} references unknown port "${ref.portId}" on device "${dev.device.name}"`,
        `${path}/portId`,
        [ref.deviceId, ref.portId],
      );
    }
  };

  doc.links.forEach((l, i) => {
    checkEndpoint(l.a, `/links/${i}/a`, `Link "${l.id}" endpoint A`);
    checkEndpoint(l.b, `/links/${i}/b`, `Link "${l.id}" endpoint B`);
  });

  doc.logicalLinks.forEach((l, i) => {
    l.endpoints.forEach((e, j) => {
      checkEndpoint(e, `/logicalLinks/${i}/endpoints/${j}`, `Logical link "${l.id}" endpoint`);
    });
    l.memberLinkIds?.forEach((id, j) => {
      if (!ctx.links.has(id)) {
        bad(
          `Logical link "${l.id}" references unknown member link "${id}"`,
          `/logicalLinks/${i}/memberLinkIds/${j}`,
          [l.id, id],
        );
      }
    });
    if (l.networkId !== undefined && !ctx.networks.has(l.networkId)) {
      bad(
        `Logical link "${l.id}" references unknown network "${l.networkId}"`,
        `/logicalLinks/${i}/networkId`,
        [l.id, l.networkId],
      );
    }
  });

  doc.devices.forEach((d, i) => {
    if (d.hostId !== undefined && !ctx.devices.has(d.hostId)) {
      bad(`Device "${d.name}" has unknown host "${d.hostId}"`, `/devices/${i}/hostId`, [
        d.id,
        d.hostId,
      ]);
    }
    if (d.groupId !== undefined && !ctx.groups.has(d.groupId)) {
      bad(`Device "${d.name}" is in unknown group "${d.groupId}"`, `/devices/${i}/groupId`, [
        d.id,
        d.groupId,
      ]);
    }
    if (d.rack) {
      const g = ctx.groups.get(d.rack.groupId);
      if (!g) {
        bad(
          `Device "${d.name}" is placed in unknown rack "${d.rack.groupId}"`,
          `/devices/${i}/rack/groupId`,
          [d.id, d.rack.groupId],
        );
      } else if (g.group.kind !== "rack") {
        bad(
          `Device "${d.name}" is placed in group "${g.group.name}" which is not a rack (kind "${g.group.kind}")`,
          `/devices/${i}/rack/groupId`,
          [d.id, d.rack.groupId],
        );
      }
    }
    if (d.mgmt?.networkId !== undefined && !ctx.networks.has(d.mgmt.networkId)) {
      bad(
        `Device "${d.name}" has unknown management network "${d.mgmt.networkId}"`,
        `/devices/${i}/mgmt/networkId`,
        [d.id, d.mgmt.networkId],
      );
    }
    d.ports.forEach((p, j) => {
      const base = `/devices/${i}/ports/${j}`;
      const v = p.vlan;
      if (v?.untaggedNetworkId !== undefined && !ctx.networks.has(v.untaggedNetworkId)) {
        bad(
          `Port "${d.name}:${p.name}" has unknown untagged network "${v.untaggedNetworkId}"`,
          `${base}/vlan/untaggedNetworkId`,
          [d.id, p.id, v.untaggedNetworkId],
        );
      }
      v?.taggedNetworkIds?.forEach((id, k) => {
        if (!ctx.networks.has(id)) {
          bad(
            `Port "${d.name}:${p.name}" has unknown tagged network "${id}"`,
            `${base}/vlan/taggedNetworkIds/${k}`,
            [d.id, p.id, id],
          );
        }
      });
      if (p.parentPortId !== undefined && !ctx.ports.get(d.id)?.has(p.parentPortId)) {
        bad(
          `Port "${d.name}:${p.name}" has unknown parent port "${p.parentPortId}"`,
          `${base}/parentPortId`,
          [d.id, p.id, p.parentPortId],
        );
      }
    });
    d.portGroups.forEach((pg, j) => {
      pg.portIds.forEach((id, k) => {
        if (!ctx.ports.get(d.id)?.has(id)) {
          bad(
            `Port group "${pg.label ?? pg.id}" of device "${d.name}" lists unknown port "${id}"`,
            `/devices/${i}/portGroups/${j}/portIds/${k}`,
            [d.id, id],
          );
        }
      });
    });
  });

  doc.groups.forEach((g, i) => {
    if (g.parentId !== undefined && !ctx.groups.has(g.parentId)) {
      bad(`Group "${g.name}" has unknown parent "${g.parentId}"`, `/groups/${i}/parentId`, [
        g.id,
        g.parentId,
      ]);
    }
  });

  doc.networks.forEach((n, i) => {
    if (n.gatewayDeviceId !== undefined && !ctx.devices.has(n.gatewayDeviceId)) {
      bad(
        `Network "${n.name}" has unknown gateway device "${n.gatewayDeviceId}"`,
        `/networks/${i}/gatewayDeviceId`,
        [n.id, n.gatewayDeviceId],
      );
    }
    n.addresses?.forEach((a, j) => {
      const base = `/networks/${i}/addresses/${j}`;
      if (a.deviceId === undefined) return;
      if (!ctx.devices.has(a.deviceId)) {
        bad(
          `IP address "${a.address}" of network "${n.name}" is assigned to unknown device "${a.deviceId}"`,
          `${base}/deviceId`,
          [n.id, a.id, a.deviceId],
        );
      } else if (a.portId !== undefined && !ctx.ports.get(a.deviceId)?.has(a.portId)) {
        bad(
          `IP address "${a.address}" of network "${n.name}" is assigned to unknown port "${a.portId}" on device "${deviceName(ctx, a.deviceId)}"`,
          `${base}/portId`,
          [n.id, a.id, a.deviceId, a.portId],
        );
      }
    });
  });

  doc.views.forEach((v, vi) => {
    const placed = new Set(v.nodes.map((n) => n.ref));
    v.nodes.forEach((n, i) => {
      if (!hasEntity(n.ref)) {
        bad(
          `View "${v.name}" has a node for unknown device or group "${n.ref}"`,
          `/views/${vi}/nodes/${i}/ref`,
          [n.ref],
        );
      }
      if (n.parentRef !== undefined) {
        if (!hasEntity(n.parentRef)) {
          bad(
            `View "${v.name}": node "${n.ref}" has unknown parent "${n.parentRef}"`,
            `/views/${vi}/nodes/${i}/parentRef`,
            [n.ref, n.parentRef],
          );
        } else if (!placed.has(n.parentRef)) {
          bad(
            `View "${v.name}": parent "${n.parentRef}" of node "${n.ref}" has no node in this view`,
            `/views/${vi}/nodes/${i}/parentRef`,
            [n.ref, n.parentRef],
          );
        }
      }
    });
    v.edges?.forEach((e, i) => {
      if (!ctx.links.has(e.ref) && !ctx.logicalLinkIds.has(e.ref)) {
        bad(
          `View "${v.name}" has an edge for unknown link "${e.ref}"`,
          `/views/${vi}/edges/${i}/ref`,
          [e.ref],
        );
      }
    });
  });
  return out;
}

/** SEM003: a port is an endpoint of more than one physical link. */
export function sharedPorts(ctx: Ctx): Problem[] {
  const users = new Map<string, { deviceId: string; portId: string; links: number[] }>();
  ctx.doc.links.forEach((l, i) => {
    const keys = new Map<string, { deviceId: string; portId: string }>();
    for (const e of [l.a, l.b]) keys.set(portKey(e.deviceId, e.portId), e);
    for (const [key, e] of keys) {
      if (!ctx.ports.get(e.deviceId)?.has(e.portId)) continue;
      const u = users.get(key) ?? { deviceId: e.deviceId, portId: e.portId, links: [] };
      u.links.push(i);
      users.set(key, u);
    }
  });
  const out: Problem[] = [];
  for (const u of users.values()) {
    if (u.links.length < 2) continue;
    const second = ctx.doc.links[u.links[1] as number];
    if (!second) continue;
    const side = second.a.deviceId === u.deviceId && second.a.portId === u.portId ? "a" : "b";
    const ids = u.links.map((i) => ctx.doc.links[i]?.id ?? "");
    out.push(
      problem(
        "SEM003",
        `Port "${portLabel(ctx, u.deviceId, u.portId)}" is used by ${u.links.length} links`,
        `/links/${u.links[1]}/${side}/portId`,
        [u.deviceId, u.portId, ...ids],
      ),
    );
  }
  return out;
}

/** Finds cycles in a functional graph (each node has at most one parent). */
function findCycles(order: string[], parentOf: Map<string, string>): string[][] {
  const state = new Map<string, 1 | 2>(); // 1 = on current walk, 2 = finished
  const cycles: string[][] = [];
  for (const start of order) {
    if (state.has(start)) continue;
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur !== undefined && !state.has(cur)) {
      state.set(cur, 1);
      path.push(cur);
      cur = parentOf.get(cur);
    }
    if (cur !== undefined && state.get(cur) === 1) {
      cycles.push(path.slice(path.indexOf(cur)));
    }
    for (const n of path) state.set(n, 2);
  }
  return cycles;
}

/** SEM004: cycles in hostId, group parentId and view node parentRef chains. */
export function cycles(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  const { doc } = ctx;

  const report = (
    cyc: string[],
    what: string,
    indexOf: (id: string) => number,
    pathOf: (index: number) => string,
    nameOf: (id: string) => string,
  ) => {
    // Anchor the problem at the cycle member that comes first in the document.
    const anchor = cyc.reduce((best, id) => (indexOf(id) < indexOf(best) ? id : best));
    const names =
      cyc.length === 1 ? nameOf(anchor) : [...cyc, cyc[0] as string].map(nameOf).join(" -> ");
    out.push(
      problem(
        "SEM004",
        cyc.length === 1 ? `${what} "${names}" refers to itself` : `${what} cycle: ${names}`,
        pathOf(indexOf(anchor)),
        [...cyc].sort(),
      ),
    );
  };

  const hostOf = new Map<string, string>();
  for (const [id, { device }] of ctx.devices) if (device.hostId) hostOf.set(id, device.hostId);
  for (const cyc of findCycles([...ctx.devices.keys()], hostOf)) {
    report(
      cyc,
      "Host",
      (id) => ctx.devices.get(id)?.index ?? 0,
      (i) => `/devices/${i}/hostId`,
      (id) => deviceName(ctx, id),
    );
  }

  const parentOf = new Map<string, string>();
  for (const [id, { group }] of ctx.groups) if (group.parentId) parentOf.set(id, group.parentId);
  for (const cyc of findCycles([...ctx.groups.keys()], parentOf)) {
    report(
      cyc,
      "Group parent",
      (id) => ctx.groups.get(id)?.index ?? 0,
      (i) => `/groups/${i}/parentId`,
      (id) => ctx.groups.get(id)?.group.name ?? id,
    );
  }

  doc.views.forEach((v, vi) => {
    const nodeIndex = new Map<string, number>();
    const nodeParent = new Map<string, string>();
    v.nodes.forEach((n, i) => {
      if (nodeIndex.has(n.ref)) return;
      nodeIndex.set(n.ref, i);
      if (n.parentRef !== undefined) nodeParent.set(n.ref, n.parentRef);
    });
    for (const cyc of findCycles([...nodeIndex.keys()], nodeParent)) {
      report(
        cyc,
        `View "${v.name}" nesting`,
        (id) => nodeIndex.get(id) ?? 0,
        (i) => `/views/${vi}/nodes/${i}/parentRef`,
        (id) => ctx.devices.get(id)?.device.name ?? ctx.groups.get(id)?.group.name ?? id,
      );
    }
  });
  return out;
}

/** SEM005: every port belongs to exactly one port group of its device. */
export function portGroupMembership(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  ctx.doc.devices.forEach((d, di) => {
    const seen = new Map<string, number>();
    d.portGroups.forEach((pg, gi) => {
      pg.portIds.forEach((id, k) => {
        if (!ctx.ports.get(d.id)?.has(id)) return; // SEM002
        const n = (seen.get(id) ?? 0) + 1;
        seen.set(id, n);
        if (n === 2) {
          out.push(
            problem(
              "SEM005",
              `Port "${d.name}:${ctx.ports.get(d.id)?.get(id)?.name ?? id}" is listed more than once in the port groups of its device`,
              `/devices/${di}/portGroups/${gi}/portIds/${k}`,
              [d.id, id],
            ),
          );
        }
      });
    });
    d.ports.forEach((p, pi) => {
      if (!seen.has(p.id)) {
        out.push(
          problem(
            "SEM005",
            `Port "${d.name}:${p.name}" does not belong to any port group`,
            `/devices/${di}/ports/${pi}`,
            [d.id, p.id],
          ),
        );
      }
    });
  });
  return out;
}

/** SEM006: link with both ends on the same port. */
export function selfLinks(ctx: Ctx): Problem[] {
  const out: Problem[] = [];
  ctx.doc.links.forEach((l, i) => {
    if (l.a.deviceId === l.b.deviceId && l.a.portId === l.b.portId) {
      out.push(
        problem(
          "SEM006",
          `Link "${l.id}" connects port "${portLabel(ctx, l.a.deviceId, l.a.portId)}" to itself`,
          `/links/${i}`,
          [l.id, l.a.deviceId, l.a.portId],
        ),
      );
    }
  });
  return out;
}
