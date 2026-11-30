import type { ParseResult } from "@netstack/format";

export const FILE_EXTENSION = ".netstack.json";

/** `My Home Lab!` -> `my-home-lab.netstack.json` (always a usable file name). */
export function fileNameFor(documentName: string): string {
  const slug = documentName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${slug || "network"}${FILE_EXTENSION}`;
}

export interface OpenProblem {
  /** JSON pointer ("" = document root). */
  pointer: string;
  message: string;
}

export interface OpenFailure {
  fileName: string;
  /** JSON syntax error, when the file is not JSON at all. */
  parseError?: string;
  errors: OpenProblem[];
}

export const MAX_SHOWN_ERRORS = 50;

/** What the "Could not open" dialog shows for a failed parse. */
export function openFailureFrom(fileName: string, result: ParseResult): OpenFailure {
  return {
    fileName,
    ...(result.parseError ? { parseError: result.parseError } : {}),
    errors: result.schemaErrors.map((e) => ({ pointer: e.path, message: e.message })),
  };
}

/** Splits errors into the ones displayed and how many are left out. */
export function capErrors<T>(errors: readonly T[], max = MAX_SHOWN_ERRORS) {
  return { shown: errors.slice(0, max), hidden: Math.max(0, errors.length - max) };
}

/** "Upgraded from 1.0.0 to 1.1.0" for the applied migrations (`"from -> to"` strings), or null. */
export function migrationMessage(applied: readonly string[]): string | null {
  const first = applied[0]?.split(" -> ")[0];
  const last = applied.at(-1)?.split(" -> ")[1];
  if (!first || !last) return null;
  return `Upgraded from ${first} to ${last}`;
}

export function isAbortError(e: unknown): boolean {
  return e instanceof DOMException
    ? e.name === "AbortError"
    : (e as Error | null)?.name === "AbortError";
}
