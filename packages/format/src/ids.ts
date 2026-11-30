/** New stable entity id (matches the schema's Id pattern). */
export function newId(): string {
  return crypto.randomUUID();
}
