import type { NetstackDocument } from "./generated/types";
import { migrate } from "./migrate";
import type { Problem, SchemaError } from "./problems";
import { validateSemantics } from "./semantics";
import { validateSchema } from "./validate";

export interface ParseResult {
  /** True when the text parsed as JSON and is schema-valid. Semantic problems do not fail it. */
  ok: boolean;
  doc?: NetstackDocument;
  schemaErrors: SchemaError[];
  /** Semantic findings (only computed for schema-valid documents). */
  problems: Problem[];
  migrationsApplied: string[];
  parseError?: string;
}

/** JSON.parse -> migrate -> schema validation -> semantic validation. */
export function parseDocument(text: string): ParseResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return {
      ok: false,
      schemaErrors: [],
      problems: [],
      migrationsApplied: [],
      parseError: e instanceof Error ? e.message : String(e),
    };
  }
  const { doc: migrated, applied } = migrate(json);
  const result = validateSchema(migrated);
  if (!result.ok) {
    return { ok: false, schemaErrors: result.errors, problems: [], migrationsApplied: applied };
  }
  return {
    ok: true,
    doc: result.doc,
    schemaErrors: [],
    problems: validateSemantics(result.doc),
    migrationsApplied: applied,
  };
}
