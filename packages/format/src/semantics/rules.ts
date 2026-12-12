import type { Problem, ProblemSeverity } from "../problems";

export interface SemanticRule {
  code: string;
  severity: ProblemSeverity;
  title: string;
  description: string;
}

/** Catalogue of semantic rules. Codes are a stable public contract; never renumber or reuse. */
export const SEMANTIC_RULES: readonly SemanticRule[] = [
  {
    code: "SEM001",
    severity: "error",
    title: "Duplicate id",
    description:
      "Ids must be unique within devices, links, logical links, groups, networks and views; IP address and range ids across the whole document; port ids and port group ids within a device; node refs within a view.",
  },
  {
    code: "SEM002",
    severity: "error",
    title: "Unresolved reference",
    description:
      "A reference points to an entity that does not exist (link and logical link endpoints, member links, host, group, rack, management network, VLAN networks, parent group, gateway, port groups, view nodes and edges, the device and port an IP address is assigned to). View node parentRef must be a group or device that also has a node in the same view; rack.groupId must be a group of kind rack.",
  },
  {
    code: "SEM003",
    severity: "error",
    title: "Port used by several links",
    description: "A port can be the endpoint of at most one physical link.",
  },
  {
    code: "SEM004",
    severity: "error",
    title: "Reference cycle",
    description:
      "Device hostId chains, group parentId chains and view node parentRef chains must not contain cycles (including self-references).",
  },
  {
    code: "SEM005",
    severity: "error",
    title: "Port group membership",
    description: "Every port must belong to exactly one port group of its device.",
  },
  {
    code: "SEM006",
    severity: "error",
    title: "Link to itself",
    description: "A link must not connect a port to itself.",
  },
  {
    code: "SEM101",
    severity: "warning",
    title: "Incompatible connectors",
    description:
      "The two ports of a physical link cannot be physically connected, taking transceiver modules and the cable medium into account. Wireless ports cannot be in physical links.",
  },
  {
    code: "SEM102",
    severity: "warning",
    title: "Speed mismatch",
    description:
      "The linked ports declare no common speed, or the negotiated speed is not supported by a port that declares its speeds.",
  },
  {
    code: "SEM103",
    severity: "warning",
    title: "PoE problem",
    description:
      "A PoE powered device is not linked to a PoE source, the source supports a lower PoE standard than the device needs, the device draws more than the per-port budget of the source port, or the total draw exceeds the PoE budget of the source device.",
  },
  {
    code: "SEM104",
    severity: "warning",
    title: "Cable unsuitable for speed or length",
    description:
      "The cable category cannot carry the link speed, or the cable is longer than the maximum for its medium and speed.",
  },
  {
    code: "SEM105",
    severity: "warning",
    title: "Rack placement conflict",
    description:
      "Devices overlap in the same rack face, or a device extends beyond the height of its rack.",
  },
  {
    code: "SEM106",
    severity: "warning",
    title: "Management address problem",
    description:
      "A management IP address is used by several devices (compared in canonical form, so equivalent IPv6 spellings match), or lies outside the CIDR of its management network.",
  },
  {
    code: "SEM109",
    severity: "warning",
    title: "IPAM address or range outside network",
    description:
      "An IP address or range of a network cannot be parsed, its address family has no CIDR on the network, or it lies outside that CIDR. A range must not start after it ends or mix IPv4 and IPv6, and ranges of one network must not overlap. (SEM107 and SEM108 are reserved for power.)",
  },
  {
    code: "SEM110",
    severity: "warning",
    title: "IPAM address conflict",
    description:
      "The same IP address is documented more than once in the document, equals the management address of a different device than the one it is assigned to, or has a status other than dhcp inside a dhcp range of its network.",
  },
  {
    code: "SEM201",
    severity: "info",
    title: "Isolated or unplaced device",
    description:
      "A device has no connections of any kind, or does not appear in any view (devices with a host are exempt from the latter).",
  },
];

const SEVERITY = new Map(SEMANTIC_RULES.map((r) => [r.code, r.severity]));

/** Builds a problem using the severity registered for its code. */
export function problem(
  code: string,
  message: string,
  path: string | undefined,
  entityIds: string[],
): Problem {
  const p: Problem = { code, severity: SEVERITY.get(code) ?? "error", message, entityIds };
  if (path !== undefined) p.path = path;
  return p;
}
