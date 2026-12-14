// Generic device presets. To add one: drop a JSON file in ../generic and list it below.
import type { DeviceCategory, DeviceType } from "@netstack/format";
import accessPoint from "../generic/access-point.json";
import container from "../generic/container.json";
import firewall from "../generic/firewall.json";
import gateway from "../generic/gateway.json";
import gatewayRack from "../generic/gateway-rack.json";
import gatewayWifi from "../generic/gateway-wifi.json";
import genericBox from "../generic/generic-box.json";
import hypervisor from "../generic/hypervisor.json";
import internet from "../generic/internet.json";
import laptop from "../generic/laptop.json";
import modem from "../generic/modem.json";
import nas from "../generic/nas.json";
import ont from "../generic/ont.json";
import patchPanel from "../generic/patch-panel.json";
import pc from "../generic/pc.json";
import poeInjector from "../generic/poe-injector.json";
import router from "../generic/router.json";
import server from "../generic/server.json";
import switchBase from "../generic/switch.json";
import switchL3 from "../generic/switch-l3.json";
import switchPoe from "../generic/switch-poe.json";
import vm from "../generic/vm.json";
import { vendorSlug } from "./slug";

export {
  defaultBaseName,
  type InstantiateOptions,
  instantiateTemplate,
  nextName,
} from "./instantiate";
export { type ResolvedPortSet, resolvePortSets, templatePortSets } from "./port-sets";
export { vendorSlug };

export interface TemplateGroup {
  id: string;
  label: string;
  templates: DeviceType[];
}

const raw: unknown[] = [
  accessPoint,
  container,
  firewall,
  gateway,
  gatewayRack,
  gatewayWifi,
  genericBox,
  hypervisor,
  internet,
  laptop,
  modem,
  nas,
  ont,
  patchPanel,
  pc,
  poeInjector,
  router,
  server,
  switchBase,
  switchL3,
  switchPoe,
  vm,
];

/** Every generic preset, in palette order within its group. Validated against device-type.schema.json by tests. */
export const genericTemplates: readonly DeviceType[] = raw as DeviceType[];

const GROUPS: { id: string; label: string; categories: DeviceCategory[] }[] = [
  {
    id: "edge",
    label: "Edge",
    categories: ["internet", "modem", "ont", "media-converter", "cloud-service"],
  },
  { id: "routing", label: "Routing", categories: ["gateway", "router", "firewall"] },
  { id: "switching", label: "Switching", categories: ["switch-l2", "switch-l3"] },
  { id: "wireless", label: "Wireless", categories: ["access-point", "wireless-controller"] },
  {
    id: "compute",
    label: "Compute",
    categories: ["server", "hypervisor", "vm", "container", "nas"],
  },
  {
    id: "endpoints",
    label: "Endpoints",
    categories: ["pc", "laptop", "phone", "printer", "camera", "iot"],
  },
  { id: "passive", label: "Passive", categories: ["patch-panel"] },
  {
    id: "power",
    label: "Power",
    categories: ["poe-injector", "ups", "pdu", "power-source", "ats"],
  },
];
const OTHER = { id: "other", label: "Other" };

/** Id of the palette group a category belongs to. */
export function groupIdOf(category: DeviceCategory): string {
  return GROUPS.find((g) => g.categories.includes(category))?.id ?? OTHER.id;
}

/** Templates grouped for the palette (empty groups omitted). */
export function groupTemplates(
  templates: readonly DeviceType[] = genericTemplates,
): TemplateGroup[] {
  const out: TemplateGroup[] = [...GROUPS.map(({ id, label }) => ({ id, label })), OTHER].map(
    (g) => ({
      ...g,
      templates: [],
    }),
  );
  for (const t of templates) {
    const id = groupIdOf(t.category);
    out.find((g) => g.id === id)?.templates.push(t);
  }
  for (const g of out) {
    g.templates.sort(
      (a, b) =>
        (GROUPS.find((x) => x.id === g.id)?.categories.indexOf(a.category) ?? 0) -
          (GROUPS.find((x) => x.id === g.id)?.categories.indexOf(b.category) ?? 0) ||
        a.catalogId.localeCompare(b.catalogId, "en", { numeric: true }),
    );
  }
  return out.filter((g) => g.templates.length > 0);
}

export const genericTemplateGroups: readonly TemplateGroup[] = groupTemplates();

const byId = new Map(genericTemplates.map((t) => [t.catalogId, t]));
/** Branded entries added at runtime by `registerTemplates` (lazy-loaded chunk). */
const registered = new Map<string, DeviceType>();

function lookup(catalogId: string): DeviceType | undefined {
  return byId.get(catalogId) ?? registered.get(catalogId);
}

/** True for ids outside the `generic/` namespace (vendor entries). */
export function isBrandedCatalogId(catalogId: string): boolean {
  return !catalogId.startsWith("generic/");
}

/**
 * Adds branded templates so `getTemplate` and `resolveCatalogId` find them. Throws when an id
 * collides with a generic preset or lives in the `generic/` namespace. Registering the same
 * entry again is a no-op; a different entry with a known branded id replaces the old one.
 */
export function registerTemplates(templates: readonly DeviceType[]): void {
  for (const t of templates) {
    if (byId.has(t.catalogId) || !isBrandedCatalogId(t.catalogId)) {
      throw new Error(`Cannot register "${t.catalogId}": id collides with a generic preset`);
    }
  }
  for (const t of templates) {
    if (registered.get(t.catalogId) === t) continue;
    registered.set(t.catalogId, t);
  }
}

/** Generic presets followed by registered branded templates (sorted by catalog id). */
export function allTemplates(): DeviceType[] {
  const branded = [...registered.values()].sort((a, b) =>
    a.catalogId.localeCompare(b.catalogId, "en", { numeric: true }),
  );
  return [...genericTemplates, ...branded];
}

/** Branded templates grouped by vendor (id = vendorSlug, label = vendor), sorted by label. */
export function vendorGroups(
  templates: readonly DeviceType[] = allTemplates().filter((t) => isBrandedCatalogId(t.catalogId)),
): TemplateGroup[] {
  const byVendor = new Map<string, TemplateGroup>();
  for (const t of templates) {
    if (!t.vendor) continue;
    const id = vendorSlug(t.vendor);
    let group = byVendor.get(id);
    if (!group) {
      group = { id, label: t.vendor, templates: [] };
      byVendor.set(id, group);
    }
    group.templates.push(t);
  }
  const groups = [...byVendor.values()];
  for (const g of groups) {
    g.templates.sort((a, b) => a.catalogId.localeCompare(b.catalogId, "en", { numeric: true }));
  }
  return groups.sort((a, b) => a.label.localeCompare(b.label, "en"));
}

export function getTemplate(catalogId: string): DeviceType | undefined {
  return lookup(catalogId);
}

/** Pre-merge catalog ids and the current preset + port counts that reproduce them. */
export const LEGACY_ALIASES: Record<
  string,
  { catalogId: string; portCounts: Record<string, number> }
> = {
  "generic/switch-5-rj45": { catalogId: "generic/switch", portCounts: { rj45: 5, sfp: 0 } },
  "generic/switch-8-rj45": { catalogId: "generic/switch", portCounts: { rj45: 8, sfp: 0 } },
  "generic/switch-16-rj45": { catalogId: "generic/switch", portCounts: { rj45: 16, sfp: 0 } },
  "generic/switch-24-rj45-4-sfp": {
    catalogId: "generic/switch",
    portCounts: { rj45: 24, sfp: 4 },
  },
  "generic/switch-48-rj45-4-sfp": {
    catalogId: "generic/switch",
    portCounts: { rj45: 48, sfp: 4 },
  },
  "generic/switch-8-rj45-2-sfp-poe": {
    catalogId: "generic/switch-poe",
    portCounts: { rj45: 8, sfp: 2 },
  },
  "generic/switch-l3-24-rj45-4-sfp": {
    catalogId: "generic/switch-l3",
    portCounts: { rj45: 24, sfp: 4 },
  },
  "generic/router-5-rj45": { catalogId: "generic/router", portCounts: { lan: 4 } },
  "generic/patch-panel-24": { catalogId: "generic/patch-panel", portCounts: { ports: 24 } },
};

/** Resolves a current or legacy catalog id; `portCounts` is set only for legacy ids. */
export function resolveCatalogId(
  catalogId: string,
): { template: DeviceType; portCounts?: Record<string, number> } | undefined {
  const direct = lookup(catalogId);
  if (direct) return { template: direct };
  const alias = LEGACY_ALIASES[catalogId];
  const template = alias ? byId.get(alias.catalogId) : undefined;
  return alias && template ? { template, portCounts: { ...alias.portCounts } } : undefined;
}
