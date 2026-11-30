import type { Group, NetstackDocument } from "@netstack/format";

/** Pure patches for the group inspector and the device placement section. */

export const GROUP_KINDS = ["site", "building", "floor", "room", "rack", "zone", "custom"] as const;

export type GroupPatch = Partial<Omit<Group, "id">>;

/** Empty names are rejected (null: no change). */
export function groupNamePatch(group: Group, raw: string): GroupPatch | null {
  const name = raw.trim();
  return name && name !== group.name ? { name } : null;
}

/** Empty text removes the key (address, notes). */
export function groupTextPatch(
  group: Group,
  field: "address" | "notes",
  raw: string,
): GroupPatch | null {
  const value = raw.trim();
  if (value === (group[field] ?? "")) return null;
  return { [field]: value || undefined } as GroupPatch;
}

/** Whole number of rack units >= 1; empty removes the key; anything else is invalid (error text). */
export function validateHeightU(raw: string): string | undefined {
  const t = raw.trim();
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 ? undefined : "Enter a whole number of units (1 or more)";
}

export function heightUPatch(group: Group, raw: string): GroupPatch | null {
  if (validateHeightU(raw)) return null;
  const t = raw.trim();
  const heightU = t === "" ? undefined : Number(t);
  return heightU === group.heightU ? null : ({ heightU } as GroupPatch);
}

/** Ids of the group's descendants (by parentId). */
export function descendantGroupIds(doc: Pick<NetstackDocument, "groups">, id: string): Set<string> {
  const out = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const g of doc.groups) {
      if (g.parentId && (g.parentId === id || out.has(g.parentId)) && !out.has(g.id)) {
        out.add(g.id);
        grew = true;
      }
    }
  }
  return out;
}

/** Direct contents of a group: devices placed in it (groupId or rack) and child groups. */
export function groupContents(
  doc: Pick<NetstackDocument, "devices" | "groups">,
  id: string,
): { devices: number; groups: number } {
  return {
    devices: doc.devices.filter((d) => d.groupId === id || d.rack?.groupId === id).length,
    groups: doc.groups.filter((g) => g.parentId === id).length,
  };
}
