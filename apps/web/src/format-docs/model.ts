/**
 * Pure JSON Schema -> documentation model. Walks a hand-written JSON Schema 2020-12 document
 * (root object plus every `$defs` entry) and produces sections with property tables. Constructs
 * that are not understood are kept as `raw` JSON instead of throwing.
 */

export type TypeExpr =
  | { kind: "text"; text: string }
  | { kind: "ref"; name: string; href: string }
  | { kind: "array"; item: TypeExpr }
  | { kind: "map"; value: TypeExpr }
  | { kind: "enum"; values: unknown[] }
  | { kind: "const"; value: unknown }
  | { kind: "union"; items: TypeExpr[] }
  | { kind: "raw"; json: unknown };

export interface PropertyRow {
  name: string;
  type: TypeExpr;
  required: boolean;
  description: string;
  constraints: string[];
}

export interface DocSection {
  /** Definition name (`$defs` key, or the root name). */
  name: string;
  /** Anchor id, `def-<name>`. */
  id: string;
  title: string;
  description: string;
  /** Type of the definition when it is not an object with properties. */
  type?: TypeExpr;
  constraints: string[];
  rows: PropertyRow[];
  /** Schema keywords that are not rendered as rows (conditionals etc.), shown as raw JSON. */
  extras: Record<string, unknown>;
}

export interface DocsModel {
  sections: DocSection[];
}

type Schema = Record<string, unknown>;

const isObj = (v: unknown): v is Schema => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const anchorOf = (name: string) => `def-${name}`;

const REF_RE = /(?:^|[^#]*)#\/\$defs\/([^/]+)$/;

export function refName(ref: string): string | undefined {
  return REF_RE.exec(ref)?.[1];
}

const fmt = (v: unknown): string => JSON.stringify(v);

/** Short human-readable constraint strings for a schema node (validation keywords only). */
export function constraintsOf(s: Schema): string[] {
  const out: string[] = [];
  if (typeof s.format === "string") out.push(`format: ${s.format}`);
  if (typeof s.pattern === "string") out.push(`pattern: ${s.pattern}`);
  if (s.minLength !== undefined) out.push(`min length ${fmt(s.minLength)}`);
  if (s.maxLength !== undefined) out.push(`max length ${fmt(s.maxLength)}`);
  if (s.minimum !== undefined) out.push(`min ${fmt(s.minimum)}`);
  if (s.exclusiveMinimum !== undefined) out.push(`> ${fmt(s.exclusiveMinimum)}`);
  if (s.maximum !== undefined) out.push(`max ${fmt(s.maximum)}`);
  if (s.exclusiveMaximum !== undefined) out.push(`< ${fmt(s.exclusiveMaximum)}`);
  if (s.minItems !== undefined) out.push(`min items ${fmt(s.minItems)}`);
  if (s.maxItems !== undefined) out.push(`max items ${fmt(s.maxItems)}`);
  if (s.uniqueItems === true) out.push("unique items");
  if (isObj(s.propertyNames) && typeof s.propertyNames.pattern === "string") {
    out.push(`key pattern: ${s.propertyNames.pattern}`);
  }
  if ("default" in s) out.push(`default: ${fmt(s.default)}`);
  return out;
}

const text = (t: string): TypeExpr => ({ kind: "text", text: t });

/** Resolve a schema node to a type expression. Never throws. */
export function typeOf(s: unknown): TypeExpr {
  if (!isObj(s)) return s === true ? text("any") : { kind: "raw", json: s };
  if (typeof s.$ref === "string") {
    const name = refName(s.$ref);
    return name ? { kind: "ref", name, href: `#${anchorOf(name)}` } : { kind: "raw", json: s };
  }
  if (Array.isArray(s.enum)) return { kind: "enum", values: s.enum };
  if ("const" in s) return { kind: "const", value: s.const };
  for (const key of ["oneOf", "anyOf"] as const) {
    const branches = s[key];
    if (Array.isArray(branches)) {
      return { kind: "union", items: branches.map(branchType) };
    }
  }
  const t = s.type;
  if (Array.isArray(t) && t.every((x) => typeof x === "string")) {
    return { kind: "union", items: t.map((x) => text(String(x))) };
  }
  if (t === "array") return { kind: "array", item: "items" in s ? typeOf(s.items) : text("any") };
  if (t === "object") {
    const ap = s.additionalProperties;
    const hasProps = isObj(s.properties) && Object.keys(s.properties).length > 0;
    if (!hasProps && isObj(ap)) return { kind: "map", value: typeOf(ap) };
    if (!hasProps && ap === true) return { kind: "map", value: text("any") };
    return text("object");
  }
  if (typeof t === "string") return text(t);
  return { kind: "raw", json: s };
}

/** A union branch: like typeOf, but primitive branches carry their constraints (e.g. a pattern). */
function branchType(s: unknown): TypeExpr {
  const base = typeOf(s);
  if (base.kind === "text" && isObj(s)) {
    const c = constraintsOf(s);
    if (c.length > 0) return text(`${base.text} (${c.join(", ")})`);
  }
  return base;
}

function itemConstraints(s: Schema): string[] {
  if (s.type === "array" && isObj(s.items) && typeof s.items.$ref !== "string") {
    return constraintsOf(s.items).map((c) => `each: ${c}`);
  }
  if (isObj(s.additionalProperties) && s.type === "object") {
    return constraintsOf(s.additionalProperties).map((c) => `each value: ${c}`);
  }
  return [];
}

/** Rows for the properties of an object schema; inline nested objects are flattened (a.b, a[].b). */
export function rowsOf(s: Schema, prefix = ""): PropertyRow[] {
  const props = isObj(s.properties) ? s.properties : {};
  const required = new Set(Array.isArray(s.required) ? s.required.map(String) : []);
  const rows: PropertyRow[] = [];
  for (const [key, raw] of Object.entries(props)) {
    const name = `${prefix}${key}`;
    const prop = isObj(raw) ? raw : {};
    const isReq = required.has(key);
    const row: PropertyRow = {
      name,
      type: typeOf(raw),
      required: isReq,
      description: str(prop.description),
      constraints: [...constraintsOf(prop), ...itemConstraints(prop)],
    };
    rows.push(row);
    if (prop.type === "object" && isObj(prop.properties)) {
      rows.push(...rowsOf(prop, `${name}.`));
    } else if (
      prop.type === "array" &&
      isObj(prop.items) &&
      prop.items.type === "object" &&
      isObj(prop.items.properties)
    ) {
      rows.push(...rowsOf(prop.items, `${name}[].`));
    }
  }
  return rows;
}

const HANDLED = new Set([
  "$schema",
  "$id",
  "$defs",
  "title",
  "description",
  "type",
  "properties",
  "required",
  "additionalProperties",
  "enum",
  "const",
  "oneOf",
  "anyOf",
  "items",
  "format",
  "pattern",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minItems",
  "maxItems",
  "uniqueItems",
  "propertyNames",
  "default",
  "$ref",
]);

export function sectionOf(name: string, schema: unknown): DocSection {
  const s = isObj(schema) ? schema : {};
  const hasRows = s.type === "object" && isObj(s.properties);
  const extras: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) if (!HANDLED.has(k)) extras[k] = v;
  const type = hasRows ? undefined : typeOf(schema);
  const constraints = [...constraintsOf(s), ...itemConstraints(s)];
  if (hasRows && s.additionalProperties === false) constraints.push("no additional properties");
  return {
    name,
    id: anchorOf(name),
    title: str(s.title) || name,
    description: str(s.description),
    ...(type ? { type } : {}),
    constraints,
    rows: hasRows ? rowsOf(s) : [],
    extras,
  };
}

/** Root object first (as `rootName`), then every `$defs` entry in declaration order. */
export function buildDocsModel(schema: unknown, rootName: string): DocsModel {
  const sections = [sectionOf(rootName, schema)];
  const defs = isObj(schema) && isObj(schema.$defs) ? schema.$defs : {};
  for (const [name, def] of Object.entries(defs)) sections.push(sectionOf(name, def));
  return { sections };
}

/** True when the expression (recursively) contains a `raw` node. */
export function hasRaw(t: TypeExpr): boolean {
  switch (t.kind) {
    case "raw":
      return true;
    case "array":
      return hasRaw(t.item);
    case "map":
      return hasRaw(t.value);
    case "union":
      return t.items.some(hasRaw);
    default:
      return false;
  }
}
