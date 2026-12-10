// Public base URL of the published schemas (served by apps/web at /schema/v1/). The schema files
// carry the same base in their `$id` (schema/netstack.schema.json, schema/device-type.schema.json);
// keep them in sync and run `mise run gen` after changing it.
export const SCHEMA_BASE_URL = "https://netstack.d4s4.xyz/schema/v1";

/** `$id` of the document schema. */
export const SCHEMA_URL = `${SCHEMA_BASE_URL}/netstack.schema.json`;

/** `$id` of the device template (catalog entry) schema. */
export const DEVICE_TYPE_SCHEMA_URL = `${SCHEMA_BASE_URL}/device-type.schema.json`;

/** Format version written by this library. */
export const FORMAT_VERSION = "1.2.0";
