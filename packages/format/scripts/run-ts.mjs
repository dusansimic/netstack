// Runs a TypeScript script that imports the library: esbuild-bundles it (like gen-validator) into
// a throwaway file under node_modules/.cache, then executes it with node.
// Usage: node scripts/run-ts.mjs scripts/<file>.ts [args...]
import { spawnSync } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { build } from "esbuild";
import { pkgPath, pkgRoot } from "./common.mjs";

const [entry, ...args] = process.argv.slice(2);
if (!entry) throw new Error("usage: run-ts.mjs <entry.ts> [args...]");
const dir = pkgPath("node_modules/.cache/run-ts");
await mkdir(dir, { recursive: true });
const out = `${dir}/${entry.replace(/[^\w]+/g, "_")}.mjs`;
await build({
  entryPoints: [entry],
  outfile: out,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node26",
  logLevel: "warning",
});
const r = spawnSync(process.execPath, [out, ...args], { cwd: pkgRoot, stdio: "inherit" });
await rm(out, { force: true });
process.exit(r.status ?? 1);
