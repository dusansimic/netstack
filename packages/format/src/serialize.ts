import schemaJson from "../schema/netstack.schema.json";
import type { NetstackDocument } from "./generated/types";

interface SchemaNode {
  $ref?: string;
  properties?: Record<string, SchemaNode>;
  additionalProperties?: boolean | SchemaNode;
  items?: SchemaNode;
  $defs?: Record<string, SchemaNode>;
}

const root = schemaJson as unknown as SchemaNode;

function resolve(node: SchemaNode | undefined): SchemaNode | undefined {
  let n = node;
  while (n?.$ref) {
    const name = n.$ref.replace("#/$defs/", "");
    n = root.$defs?.[name];
  }
  return n;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Re-key `value` following the schema: declared properties in schema order, free maps sorted. */
function canonicalize(value: unknown, schema: SchemaNode | undefined): unknown {
  const node = resolve(schema);
  if (!node) return value; // free-form data (e.g. extension payloads) keeps its own order
  if (Array.isArray(value)) return value.map((v) => canonicalize(v, node?.items));
  if (!isObject(value)) return value;

  const keys = Object.keys(value).filter((k) => value[k] !== undefined);
  const out: Record<string, unknown> = {};
  if (node?.properties) {
    const declared = Object.keys(node.properties);
    const extra = keys.filter((k) => !declared.includes(k)).sort();
    for (const k of [...declared.filter((k) => keys.includes(k)), ...extra]) {
      out[k] = canonicalize(value[k], node.properties[k]);
    }
  } else {
    const child =
      typeof node?.additionalProperties === "object" ? node.additionalProperties : undefined;
    for (const k of keys.sort()) out[k] = canonicalize(value[k], child);
  }
  return out;
}

/**
 * Deterministic JSON: keys in schema property order, free maps (properties, extensions) sorted
 * alphabetically, arrays keep their order, 2-space indent, trailing newline, undefined omitted.
 */
export function serializeDocument(doc: NetstackDocument): string {
  return `${JSON.stringify(canonicalize(doc, root), null, 2)}\n`;
}
