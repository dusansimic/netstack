export type ProblemSeverity = "error" | "warning" | "info";

/** A semantic (non-schema) finding. Codes (SEM001, ...) are stable; other tools may rely on them. */
export interface Problem {
  code: string;
  severity: ProblemSeverity;
  message: string;
  /** JSON pointer to the offending location, when there is one. */
  path?: string;
  /** Ids of the entities involved, for click-to-select. */
  entityIds: string[];
}

/** A JSON Schema violation. */
export interface SchemaError {
  /** JSON pointer into the validated document ("" is the root). */
  path: string;
  message: string;
  /** Ajv keyword that failed (required, additionalProperties, enum, pattern, ...). */
  keyword: string;
}
