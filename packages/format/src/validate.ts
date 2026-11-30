import type { DeviceType, NetstackDocument } from "./generated/types";
import validateDeviceTypeFn from "./generated/validate-device-type.js";
import type { ValidateFunction, ValidationError } from "./generated/validate-netstack.js";
import validateNetstackFn from "./generated/validate-netstack.js";
import type { SchemaError } from "./problems";

export type SchemaResult<T> = { ok: true; doc: T } | { ok: false; errors: SchemaError[] };

const escapePointer = (s: string) => s.replaceAll("~", "~0").replaceAll("/", "~1");

/** Turn raw Ajv output into short human-readable errors (one per problem, no anyOf noise). */
export function simplifyErrors(raw: readonly ValidationError[]): SchemaError[] {
  const out: SchemaError[] = [];
  const seen = new Set<string>();
  const push = (path: string, message: string, keyword: string) => {
    const key = `${path}\u0000${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ path, message, keyword });
  };

  // Extensible enums are anyOf[enum, x-pattern]; report them once, listing the allowed values.
  const anyOfPaths = new Set(raw.filter((e) => e.keyword === "anyOf").map((e) => e.instancePath));

  for (const e of raw) {
    const inAnyOf = e.schemaPath.includes("/anyOf/");
    switch (e.keyword) {
      case "anyOf": {
        const allowed = raw.find(
          (x) => x.instancePath === e.instancePath && x.keyword === "enum" && inEnumBranch(x),
        )?.params.allowedValues;
        if (Array.isArray(allowed)) {
          push(
            e.instancePath,
            `must be one of ${allowed.map((v) => JSON.stringify(v)).join(", ")} or a custom "x-..." value`,
            "enum",
          );
        } else push(e.instancePath, "must match one of the allowed shapes", "anyOf");
        break;
      }
      case "required":
        push(
          e.instancePath,
          `missing required property "${String(e.params.missingProperty)}"`,
          "required",
        );
        break;
      case "additionalProperties": {
        const prop = String(e.params.additionalProperty);
        push(`${e.instancePath}/${escapePointer(prop)}`, `unknown property "${prop}"`, e.keyword);
        break;
      }
      case "propertyNames":
        push(
          e.instancePath,
          `invalid key "${String(e.params.propertyName)}": extension keys must be reverse-domain namespaces like "org.example.tool"`,
          e.keyword,
        );
        break;
      case "if":
        break; // the failing `then` branch already produced a precise error
      default: {
        if (inAnyOf && anyOfPaths.has(e.instancePath)) break; // covered by the anyOf summary
        if (e.propertyName !== undefined) break; // covered by propertyNames
        push(e.instancePath, e.message ?? "invalid", e.keyword);
      }
    }
  }
  return out;
}

function inEnumBranch(e: ValidationError): boolean {
  return e.schemaPath.endsWith("/anyOf/0/enum");
}

function run<T>(fn: ValidateFunction, json: unknown): SchemaResult<T> {
  if (fn(json)) return { ok: true, doc: json as T };
  return { ok: false, errors: simplifyErrors(fn.errors ?? []) };
}

/** Validate against the netstack document JSON Schema using the precompiled validator. */
export function validateSchema(json: unknown): SchemaResult<NetstackDocument> {
  return run<NetstackDocument>(validateNetstackFn, json);
}

/** Validate a device template (catalog entry) against device-type.schema.json. */
export function validateDeviceType(json: unknown): SchemaResult<DeviceType> {
  return run<DeviceType>(validateDeviceTypeFn, json);
}
