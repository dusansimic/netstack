import type { LogicalLinkKind } from "@netstack/format";
import type { NewLogicalLink } from "@/store";

export const PROTOCOLS = [
  "wireguard",
  "ipsec",
  "openvpn",
  "tailscale",
  "zerotier",
  "gre",
  "vxlan",
] as const;

/** Kinds that carry a `properties.protocol`. */
export const showsProtocol = (kind: string) => kind === "vpn" || kind === "tunnel";
/** Kinds made of physical member links. */
export const showsMembers = (kind: string) => kind === "lag" || kind === "stack";

export interface LogicalFormValues {
  kind: string;
  protocol: string;
  label: string;
  interfaceA: string;
  interfaceB: string;
  memberLinkIds: readonly string[];
}

/** The logical link to create for a connection between devices `a` and `b`. Empty fields are omitted. */
export function buildLogicalLink(a: string, b: string, v: LogicalFormValues): NewLogicalLink {
  const end = (deviceId: string, iface: string) => {
    const name = iface.trim();
    return name ? { deviceId, interfaceName: name } : { deviceId };
  };
  const protocol = v.protocol.trim();
  const label = v.label.trim();
  return {
    kind: v.kind as LogicalLinkKind,
    endpoints: [end(a, v.interfaceA), end(b, v.interfaceB)],
    ...(label ? { label } : {}),
    ...(showsProtocol(v.kind) && protocol ? { properties: { protocol } } : {}),
    ...(showsMembers(v.kind) && v.memberLinkIds.length > 0
      ? { memberLinkIds: [...v.memberLinkIds] }
      : {}),
  };
}
