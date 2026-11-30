import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const pkgRoot = fileURLToPath(new URL("..", import.meta.url));
export const pkgPath = (rel) => fileURLToPath(new URL(`../${rel}`, import.meta.url));

export async function readSchemas() {
  const read = async (f) => JSON.parse(await readFile(pkgPath(`schema/${f}`), "utf8"));
  return {
    netstack: await read("netstack.schema.json"),
    deviceType: await read("device-type.schema.json"),
  };
}

/** Format generated files with the repo's Biome config so `biome ci` passes and output is stable. */
export async function biomeFormat(files) {
  execFileSync("pnpm", ["exec", "biome", "format", "--write", ...files], {
    cwd: pkgRoot,
    stdio: "inherit",
  });
}
