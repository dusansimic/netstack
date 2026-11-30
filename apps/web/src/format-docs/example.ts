import type { NetstackDocument } from "@netstack/format";
import { FORMAT_VERSION, SCHEMA_URL } from "@netstack/format";

/** Small hand-written document shown on the /format page; validated in example.test.ts. */
export const MINIMAL_EXAMPLE: NetstackDocument = {
  $schema: SCHEMA_URL,
  formatVersion: FORMAT_VERSION,
  document: {
    id: "doc-1",
    name: "Home network",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    generator: { name: "netstack-web", version: FORMAT_VERSION },
  },
  devices: [
    {
      id: "router",
      name: "Router",
      category: "router",
      ports: [{ id: "lan1", name: "LAN 1", connector: "rj45" }],
      portGroups: [],
    },
    {
      id: "pc",
      name: "Desktop",
      category: "pc",
      ports: [{ id: "eth0", name: "eth0", connector: "rj45" }],
      portGroups: [],
    },
  ],
  links: [
    {
      id: "l1",
      a: { deviceId: "router", portId: "lan1" },
      b: { deviceId: "pc", portId: "eth0" },
    },
  ],
  logicalLinks: [],
  groups: [],
  networks: [],
  views: [
    {
      id: "main",
      name: "Main",
      nodes: [
        { ref: "router", x: 0, y: 0 },
        { ref: "pc", x: 240, y: 0 },
      ],
    },
  ],
};
