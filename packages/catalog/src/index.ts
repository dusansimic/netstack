// Generic device presets. To add one: drop a JSON file in ../generic and list it below.
import type { DeviceCategory, DeviceType } from "@netstack/format";
import accessPoint from "../generic/access-point.json";
import container from "../generic/container.json";
import firewall from "../generic/firewall.json";
import gateway from "../generic/gateway.json";
import genericBox from "../generic/generic-box.json";
import hypervisor from "../generic/hypervisor.json";
import internet from "../generic/internet.json";
import laptop from "../generic/laptop.json";
import modem from "../generic/modem.json";
import nas from "../generic/nas.json";
import ont from "../generic/ont.json";
import patchPanel24 from "../generic/patch-panel-24.json";
import pc from "../generic/pc.json";
import router5Rj45 from "../generic/router-5-rj45.json";
import server from "../generic/server.json";
import switch5Rj45 from "../generic/switch-5-rj45.json";
import switch8Rj45 from "../generic/switch-8-rj45.json";
import switch8Rj452SfpPoe from "../generic/switch-8-rj45-2-sfp-poe.json";
import switch16Rj45 from "../generic/switch-16-rj45.json";
import switch24Rj454Sfp from "../generic/switch-24-rj45-4-sfp.json";
import switch48Rj454Sfp from "../generic/switch-48-rj45-4-sfp.json";
import switchL324Rj454Sfp from "../generic/switch-l3-24-rj45-4-sfp.json";
import vm from "../generic/vm.json";

export {
  defaultBaseName,
  type InstantiateOptions,
  instantiateTemplate,
  nextName,
} from "./instantiate";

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
  genericBox,
  hypervisor,
  internet,
  laptop,
  modem,
  nas,
  ont,
  patchPanel24,
  pc,
  router5Rj45,
  server,
  switch16Rj45,
  switch24Rj454Sfp,
  switch48Rj454Sfp,
  switch5Rj45,
  switch8Rj452SfpPoe,
  switch8Rj45,
  switchL324Rj454Sfp,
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

export function getTemplate(catalogId: string): DeviceType | undefined {
  return byId.get(catalogId);
}
