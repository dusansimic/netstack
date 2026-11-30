export interface MigrationStep {
  /** Version this step upgrades from: "MAJOR.MINOR" (any patch) or "MAJOR" (any minor). */
  from: string;
  /** Exact version the document has after the step. */
  to: string;
  /** Pure upgrade; may mutate and return its argument (it receives a private copy). */
  up(doc: Record<string, unknown>): Record<string, unknown>;
}

/** Steps for released format versions. 1.0.x needs none; minors are additive. */
export const MIGRATIONS: readonly MigrationStep[] = [];

const MAX_STEPS = 100;

function matches(from: string, version: string): boolean {
  const f = from.split(".");
  const v = version.split(".");
  return f.length <= 2 && f.every((part, i) => part === v[i]);
}

/**
 * Upgrade an older document to the current format. Run BEFORE schema validation.
 * Never mutates its input. Non-objects and documents without a string `formatVersion` pass through
 * untouched so schema validation can report them.
 */
export function migrate(
  json: unknown,
  registry: readonly MigrationStep[] = MIGRATIONS,
): { doc: unknown; applied: string[] } {
  const applied: string[] = [];
  if (typeof json !== "object" || json === null || Array.isArray(json))
    return { doc: json, applied };
  let doc = json as Record<string, unknown>;
  if (typeof doc.formatVersion !== "string") return { doc, applied };

  let cloned = false;
  for (let i = 0; i < MAX_STEPS; i++) {
    const version = doc.formatVersion as string;
    const step = registry.find((s) => matches(s.from, version));
    if (!step) break;
    if (!cloned) {
      doc = structuredClone(doc);
      cloned = true;
    }
    doc = { ...step.up(doc), formatVersion: step.to };
    applied.push(`${version} -> ${step.to}`);
    if (matches(step.from, step.to)) throw new Error(`migration ${step.from} does not advance`);
  }
  return { doc, applied };
}
