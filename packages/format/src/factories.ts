import { FORMAT_VERSION, SCHEMA_URL } from "./constants";
import type { Device, Link, NetstackDocument, Port } from "./generated/types";
import { newId } from "./ids";

export interface GeneratorInfoInput {
  name: string;
  version: string;
}

/** Valid empty document with one empty view named "Main". */
export function createDocument(
  name: string,
  generator: GeneratorInfoInput = { name: "netstack-web", version: FORMAT_VERSION },
): NetstackDocument {
  const now = new Date().toISOString();
  return {
    $schema: SCHEMA_URL,
    formatVersion: FORMAT_VERSION,
    document: { id: newId(), name, createdAt: now, updatedAt: now, generator },
    devices: [],
    links: [],
    logicalLinks: [],
    groups: [],
    networks: [],
    views: [{ id: "main", name: "Main", nodes: [] }],
  };
}

/** Device with a fresh id and no ports; any field can be overridden. */
export function createDevice(init: Pick<Device, "name" | "category"> & Partial<Device>): Device {
  return { id: newId(), ports: [], portGroups: [], ...init };
}

/** Port with a fresh id. */
export function createPort(init: Pick<Port, "name" | "connector"> & Partial<Port>): Port {
  return { id: newId(), ...init };
}

/** Physical link with a fresh id. */
export function createLink(init: Pick<Link, "a" | "b"> & Partial<Link>): Link {
  return { id: newId(), ...init };
}
