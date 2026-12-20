// After `vite build`: the initial JS (entry chunk and everything it imports statically) must not
// contain branded catalog data. The data must sit in its own lazily loaded chunk.
// Usage: node scripts/check-bundle.mjs [distDir]
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const devicesDir = path.resolve(root, "../../packages/catalog/devices");
const distArg = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, "dist");

const fail = (msg) => {
  console.error(`check-bundle: ${msg}`);
  process.exit(1);
};

/** Catalog ids of all branded entries: "<vendor>/<model>" from devices/**.json paths. */
function brandedIds() {
  const ids = [];
  for (const vendor of readdirSync(devicesDir)) {
    const dir = path.join(devicesDir, vendor);
    if (!statSync(dir).isDirectory()) continue;
    for (const file of readdirSync(dir)) {
      if (file.endsWith(".json")) ids.push(`${vendor}/${file.slice(0, -".json".length)}`);
    }
  }
  return ids;
}

// The Cloudflare Vite plugin may emit the client under dist/client.
const clientDir = [distArg, path.join(distArg, "client")].find((d) =>
  existsSync(path.join(d, "index.html")),
);
if (!clientDir) fail(`no index.html in ${distArg} (or its client/ folder); run the build first`);

const ids = brandedIds();
if (ids.length === 0) fail(`no branded entries found in ${devicesDir}`);

const html = readFileSync(path.join(clientDir, "index.html"), "utf8");
const entries = [];
for (const m of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+\.js)"[^>]*>/g)) {
  entries.push(m[1]);
}
if (entries.length === 0) fail("index.html references no JavaScript");

const resolveFile = (ref, from) => {
  const base = ref.startsWith("/") ? clientDir : path.dirname(from);
  return path.normalize(path.join(base, ref));
};

// Static imports only: `import ... from "x"`, `import "x"`, `export ... from "x"` (not `import("x")`).
const STATIC_IMPORT = /\b(?:import|export)\s*(?:[^"'()]*?\bfrom\s*)?["']([^"']+\.js)["']/g;

const initial = new Set();
const queue = entries.map((e) => resolveFile(e, path.join(clientDir, "index.html")));
while (queue.length > 0) {
  const file = queue.pop();
  if (!file || initial.has(file)) continue;
  initial.add(file);
  if (!existsSync(file)) fail(`missing chunk ${path.relative(clientDir, file)}`);
  const code = readFileSync(file, "utf8");
  for (const m of code.matchAll(STATIC_IMPORT)) queue.push(resolveFile(m[1], file));
}

const leaks = [];
for (const file of initial) {
  const code = readFileSync(file, "utf8");
  for (const id of ids)
    if (code.includes(id)) leaks.push(`${path.relative(clientDir, file)}: ${id}`);
}
if (leaks.length > 0) {
  fail(`branded catalog data found in the initial bundle:\n  ${leaks.join("\n  ")}`);
}

const assetsDir = path.join(clientDir, "assets");
const branded = readdirSync(assetsDir)
  .filter((f) => f.endsWith(".js"))
  .map((f) => path.join(assetsDir, f))
  .filter((f) => {
    const code = readFileSync(f, "utf8");
    return ids.some((id) => code.includes(id));
  });
if (branded.length === 0)
  fail("no emitted chunk contains branded catalog data (was it tree-shaken?)");
for (const f of branded) {
  const gz = gzipSync(readFileSync(f)).length;
  console.log(
    `check-bundle: ok - ${path.relative(clientDir, f)} holds branded data (${(gz / 1024).toFixed(1)} kB gzip); ${initial.size} initial chunks are clean`,
  );
}
