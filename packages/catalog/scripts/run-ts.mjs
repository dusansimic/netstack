// Runs a TypeScript script of this package: esbuild-bundles it into a throwaway file under
// node_modules/.cache, then executes it with node (cwd = package root).
// Usage: node scripts/run-ts.mjs scripts/<file>.ts [args...]
import { spawnSync } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const pkgRoot = fileURLToPath(new URL("..", import.meta.url));
const [entry, ...args] = process.argv.slice(2);
if (!entry) throw new Error("usage: run-ts.mjs <entry.ts> [args...]");
const dir = fileURLToPath(new URL("../node_modules/.cache/run-ts", import.meta.url));
await mkdir(dir, { recursive: true });
const out = `${dir}/${entry.replace(/[^\w]+/g, "_")}.mjs`;
await build({
  entryPoints: [`${pkgRoot}${entry}`],
  outfile: out,
  bundle: true,
  format: "esm",
  platform: "node",
  external: ["yaml"],
  target: "node26",
  logLevel: "warning",
});
const r = spawnSync(process.execPath, [out, ...args], { cwd: pkgRoot, stdio: "inherit" });
await rm(out, { force: true });
process.exit(r.status ?? 1);
