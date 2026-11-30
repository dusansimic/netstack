// PLACEHOLDER domain: the owner has not chosen a real domain yet. The schema files carry the same
// base in their `$id` (schema/netstack.schema.json, schema/device-type.schema.json); change it
// there and here, then run `mise run gen`.
export const SCHEMA_BASE_URL = "https://netstack.example/schema/v1";

/** `$id` of the document schema. */
export const SCHEMA_URL = `${SCHEMA_BASE_URL}/netstack.schema.json`;

/** `$id` of the device template (catalog entry) schema. */
export const DEVICE_TYPE_SCHEMA_URL = `${SCHEMA_BASE_URL}/device-type.schema.json`;

/** Format version written by this library. */
export const FORMAT_VERSION = "1.0.0";
