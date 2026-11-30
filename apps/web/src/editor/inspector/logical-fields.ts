import type { LogicalLink, LogicalLinkKind } from "@netstack/format";

/** Pure patches for the logical link inspector (raw form values -> document patches). */

export type LogicalPatch = Partial<Omit<LogicalLink, "id">>;

export const NO_NETWORK = "none";

export function kindPatch(link: LogicalLink, kind: string): LogicalPatch | null {
  return kind === link.kind ? null : { kind: kind as LogicalLinkKind };
}

/** Empty label removes the key. */
export function labelPatch(link: LogicalLink, raw: string): LogicalPatch | null {
  const label = raw.trim();
  if (label === (link.label ?? "")) return null;
  return { label: label || undefined } as LogicalPatch;
}

/** Sets or clears `properties.protocol`, keeping other properties; empty properties are dropped. */
export function protocolPatch(link: LogicalLink, raw: string): LogicalPatch | null {
  const protocol = raw.trim();
  const current = link.properties?.protocol;
  if (protocol === (typeof current === "string" ? current : "")) return null;
  const { protocol: _old, ...rest } = link.properties ?? {};
  const properties = protocol ? { ...rest, protocol } : rest;
  return {
    properties: Object.keys(properties).length > 0 ? properties : undefined,
  } as LogicalPatch;
}

export function networkPatch(link: LogicalLink, value: string): LogicalPatch | null {
  const networkId = value === NO_NETWORK ? undefined : value;
  return networkId === link.networkId ? null : ({ networkId } as LogicalPatch);
}

/** Sets the software interface name of endpoint `index`; empty removes it. */
export function interfacePatch(link: LogicalLink, index: number, raw: string): LogicalPatch | null {
  const end = link.endpoints[index];
  if (!end) return null;
  const name = raw.trim();
  if (name === (end.interfaceName ?? "")) return null;
  const { interfaceName: _old, ...rest } = end;
  const endpoints = link.endpoints.map((e, i) =>
    i === index ? (name ? { ...rest, interfaceName: name } : rest) : e,
  ) as LogicalLink["endpoints"];
  return { endpoints };
}

/** Adds or removes a member link; no members left removes the key. */
export function toggleMemberPatch(link: LogicalLink, linkId: string, on: boolean): LogicalPatch {
  const current = link.memberLinkIds ?? [];
  const next = on
    ? current.includes(linkId)
      ? current
      : [...current, linkId]
    : current.filter((id) => id !== linkId);
  return { memberLinkIds: next.length > 0 ? next : undefined } as LogicalPatch;
}
