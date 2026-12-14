import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { DeviceType } from "@netstack/format";

/**
 * Writes `<devicesDir>/<catalogId>.json`. Refuses to replace an existing file unless `force`.
 * Returns the written path.
 */
export async function writeDraft(
  devicesDir: string,
  draft: DeviceType,
  options: { force?: boolean } = {},
): Promise<string> {
  const file = join(devicesDir, `${draft.catalogId}.json`);
  if (existsSync(file) && !options.force) {
    throw new Error(`${file} already exists; pass --force to overwrite it`);
  }
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(draft, null, 2)}\n`);
  return file;
}
