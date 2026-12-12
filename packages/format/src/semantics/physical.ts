import type { Cable, Port } from "../generated/types";
import type { Problem } from "../problems";
import { endKind, endsCompatible } from "./connectors";
import { type Ctx, portLabel, type ResolvedLink } from "./context";
import { problem } from "./rules";

const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);

/** Speeds both ports can run at (empty when either does not declare speeds, `undefined`). */
function commonSpeeds(a: Port, b: Port): number[] | undefined {
  if (!a.speedsMbps?.length || !b.speedsMbps?.length) return undefined;
  const bs = new Set(b.speedsMbps);
  return sorted(a.speedsMbps.filter((s) => bs.has(s)));
}

/** SEM101: physical connector incompatibility. */
export function connectorProblems(ctx: Ctx, links: ResolvedLink[]): Problem[] {
  const out: Problem[] = [];
  for (const { link, index, portA, portB } of links) {
    const ids = [link.id, link.a.deviceId, link.b.deviceId];
    const wireless = [
      [link.a, portA, "a"],
      [link.b, portB, "b"],
    ] as const;
    let anyWireless = false;
    for (const [ref, port, side] of wireless) {
      if (endKind(port) === "wireless") {
        anyWireless = true;
        out.push(
          problem(
            "SEM101",
            `Wireless port "${portLabel(ctx, ref.deviceId, ref.portId)}" cannot be part of a physical link`,
            `/links/${index}/${side}/portId`,
            [link.id, ref.deviceId, ref.portId],
          ),
        );
      }
    }
    if (anyWireless) continue;
    if (!endsCompatible(endKind(portA), endKind(portB), link.cable?.medium)) {
      const cable = link.cable?.medium ? `, ${link.cable.medium} cable` : "";
      const la = portLabel(ctx, link.a.deviceId, link.a.portId);
      const lb = portLabel(ctx, link.b.deviceId, link.b.portId);
      out.push(
        problem(
          "SEM101",
          `Incompatible connectors: "${la}" (${describe(portA)}) cannot connect to "${lb}" (${describe(portB)})${cable}`,
          `/links/${index}`,
          ids,
        ),
      );
    }
  }
  return out;
}

function describe(p: Port): string {
  return p.module?.medium ? `${p.connector} with ${p.module.medium} module` : p.connector;
}

/** SEM102: speed mismatch. */
export function speedProblems(ctx: Ctx, links: ResolvedLink[]): Problem[] {
  const out: Problem[] = [];
  for (const { link, index, portA, portB } of links) {
    const la = portLabel(ctx, link.a.deviceId, link.a.portId);
    const lb = portLabel(ctx, link.b.deviceId, link.b.portId);
    const ids = [link.id, link.a.deviceId, link.b.deviceId];
    const common = commonSpeeds(portA, portB);
    if (common && common.length === 0) {
      out.push(
        problem(
          "SEM102",
          `No common speed: "${la}" supports ${sorted(portA.speedsMbps ?? []).join("/")} Mbps, "${lb}" supports ${sorted(portB.speedsMbps ?? []).join("/")} Mbps`,
          `/links/${index}`,
          ids,
        ),
      );
    }
    const n = link.negotiatedSpeedMbps;
    if (n !== undefined) {
      const unsupported = [
        [la, portA],
        [lb, portB],
      ].filter(([, p]) => (p as Port).speedsMbps?.length && !(p as Port).speedsMbps?.includes(n));
      if (unsupported.length > 0) {
        out.push(
          problem(
            "SEM102",
            `Negotiated speed ${n} Mbps is not supported by ${unsupported.map(([l]) => `"${l}"`).join(" and ")}`,
            `/links/${index}/negotiatedSpeedMbps`,
            ids,
          ),
        );
      }
    }
  }
  return out;
}

const POE_RANK: Record<string, number> = {
  "802.3af": 1,
  "802.3at": 2,
  "802.3bt-type3": 3,
  "802.3bt-type4": 4,
};
const POE_MAX_W: Record<string, number> = {
  "802.3af": 15.4,
  "802.3at": 30,
  "802.3bt-type3": 60,
  "802.3bt-type4": 90,
  "passive-24v": 24,
  "passive-48v": 48,
};
const POE_DEFAULT_W = 15.4;

/** Power a PD port is assumed to draw. */
export function pdDrawW(pd: Port): number {
  if (pd.poe?.budgetW !== undefined) return pd.poe.budgetW;
  const std = pd.poe?.standard;
  return (std && POE_MAX_W[std]) || POE_DEFAULT_W;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** SEM103: PoE problems. */
export function poeProblems(ctx: Ctx, links: ResolvedLink[]): Problem[] {
  const out: Problem[] = [];
  const drawByPse = new Map<string, { w: number; links: string[] }>();
  for (const { link, index, portA, portB } of links) {
    const ends = [
      { ref: link.a, port: portA, peer: portB, peerRef: link.b, side: "a" },
      { ref: link.b, port: portB, peer: portA, peerRef: link.a, side: "b" },
    ] as const;
    for (const { ref, port, peer, peerRef } of ends) {
      if (port.poe?.role !== "pd") continue;
      const label = portLabel(ctx, ref.deviceId, ref.portId);
      const peerLabel = portLabel(ctx, peerRef.deviceId, peerRef.portId);
      const ids = [link.id, ref.deviceId, peerRef.deviceId];
      if (peer.poe?.role !== "pse") {
        out.push(
          problem(
            "SEM103",
            `PoE powered port "${label}" is linked to "${peerLabel}" which is not a PoE source`,
            `/links/${index}`,
            ids,
          ),
        );
        continue;
      }
      const need = POE_RANK[port.poe.standard ?? ""];
      const have = POE_RANK[peer.poe.standard ?? ""];
      if (need !== undefined && have !== undefined && have < need) {
        out.push(
          problem(
            "SEM103",
            `PoE source "${peerLabel}" supports ${peer.poe.standard} but "${label}" needs ${port.poe.standard}`,
            `/links/${index}`,
            ids,
          ),
        );
      }
      if (peer.poe.budgetW !== undefined && pdDrawW(port) > peer.poe.budgetW) {
        out.push(
          problem(
            "SEM103",
            `PoE source "${peerLabel}" supplies at most ${peer.poe.budgetW} W but "${label}" draws ${round1(pdDrawW(port))} W`,
            `/links/${index}`,
            ids,
          ),
        );
      }
      const acc = drawByPse.get(peerRef.deviceId) ?? { w: 0, links: [] };
      acc.w += pdDrawW(port);
      acc.links.push(link.id);
      drawByPse.set(peerRef.deviceId, acc);
    }
  }
  for (const [deviceId, acc] of drawByPse) {
    const dev = ctx.devices.get(deviceId);
    const budget = dev?.device.capabilities?.poeBudgetW;
    if (!dev || budget === undefined || acc.w <= budget) continue;
    out.push(
      problem(
        "SEM103",
        `PoE budget of "${dev.device.name}" exceeded: ${round1(acc.w)} W drawn by ${acc.links.length} linked devices, budget ${budget} W`,
        `/devices/${dev.index}/capabilities/poeBudgetW`,
        [deviceId, ...acc.links],
      ),
    );
  }
  return out;
}

const CAT_MAX_MBPS: Record<string, number> = {
  cat5: 100,
  cat5e: 2500,
  cat6: 10000,
  cat6a: 10000,
  cat7: 10000,
  cat8: 40000,
};
const FIBER_10G_MAX_M: Record<string, number> = { om3: 300, om4: 400, om5: 400 };
const COPPER_MAX_M = 100;
const CAT6_10G_MAX_M = 55;
const CAT8_FAST_MAX_M = 30;
const DAC_MAX_M = 7;

/** Speed the link runs at: negotiated, else the highest speed both ports declare. */
function effectiveSpeed(link: { negotiatedSpeedMbps?: number }, a: Port, b: Port) {
  if (link.negotiatedSpeedMbps !== undefined) return link.negotiatedSpeedMbps;
  const common = commonSpeeds(a, b);
  return common?.length ? common[common.length - 1] : undefined;
}

/** Cable checks for one link; exported so limits can be tested table-driven. */
export function cableIssues(
  cable: Cable,
  speedMbps: number | undefined,
): { field: "category" | "lengthM"; message: string }[] {
  const issues: { field: "category" | "lengthM"; message: string }[] = [];
  const len = cable.lengthM;
  const cat = cable.category;
  if (cat !== undefined && speedMbps !== undefined) {
    const max = CAT_MAX_MBPS[cat];
    if (max !== undefined && speedMbps > max) {
      issues.push({
        field: "category",
        message: `${cat} cable supports up to ${max} Mbps but the link runs at ${speedMbps} Mbps`,
      });
    }
    if (cat === "cat6" && speedMbps >= 10000 && len !== undefined && len > CAT6_10G_MAX_M) {
      issues.push({
        field: "lengthM",
        message: `cat6 cable is limited to ${CAT6_10G_MAX_M} m at 10 Gbps, but is ${len} m`,
      });
    }
    if (cat === "cat8" && speedMbps > 10000 && len !== undefined && len > CAT8_FAST_MAX_M) {
      issues.push({
        field: "lengthM",
        message: `cat8 cable is limited to ${CAT8_FAST_MAX_M} m above 10 Gbps, but is ${len} m`,
      });
    }
    const fiberMax = FIBER_10G_MAX_M[cat];
    if (fiberMax !== undefined && speedMbps >= 10000 && len !== undefined && len > fiberMax) {
      issues.push({
        field: "lengthM",
        message: `${cat} fiber is limited to ${fiberMax} m at 10 Gbps, but is ${len} m`,
      });
    }
  }
  if (cable.medium === "copper" && len !== undefined && len > COPPER_MAX_M) {
    issues.push({
      field: "lengthM",
      message: `Copper cable is ${len} m, the maximum is ${COPPER_MAX_M} m`,
    });
  }
  if (cable.medium === "dac" && len !== undefined && len > DAC_MAX_M) {
    issues.push({
      field: "lengthM",
      message: `DAC cable is ${len} m, the maximum is ${DAC_MAX_M} m`,
    });
  }
  return issues;
}

/** SEM104: cable vs speed and length. */
export function cableProblems(ctx: Ctx, links: ResolvedLink[]): Problem[] {
  const out: Problem[] = [];
  for (const { link, index, portA, portB } of links) {
    if (!link.cable) continue;
    const speed = effectiveSpeed(link, portA, portB);
    for (const issue of cableIssues(link.cable, speed)) {
      out.push(
        problem(
          "SEM104",
          `Link "${portLabel(ctx, link.a.deviceId, link.a.portId)}" - "${portLabel(ctx, link.b.deviceId, link.b.portId)}": ${issue.message}`,
          `/links/${index}/cable/${issue.field}`,
          [link.id, link.a.deviceId, link.b.deviceId],
        ),
      );
    }
  }
  return out;
}
