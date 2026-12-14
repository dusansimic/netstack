// Imports NetBox devicetype-library files as draft catalog entries.
// Usage (from the repo root): mise run catalog:import -- <Vendor>/<File>.yaml... [--file <path>] [--slug <model-slug>] [--force] [--out <dir>]
import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { parse } from "yaml";
import netbox from "../import/netbox.json";
import rules from "../import/vendor-rules.json";
import { buildDraft } from "../src/import/draft";
import type { NetBoxDevice, NetBoxSource, VendorRules } from "../src/import/types";
import { writeDraft } from "../src/import/write";

interface Args {
  names: string[];
  files: string[];
  force: boolean;
  slug?: string;
  out: string;
}

function parseSlug(value: string | undefined): string {
  if (!value || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)) {
    throw new Error("--slug needs a lowercase slug such as ucg-ultra");
  }
  return value;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { names: [], files: [], force: false, out: resolve("devices") };
  const base = process.env.INIT_CWD ?? process.cwd();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "--") continue;
    if (a === "--force") args.force = true;
    else if (a === "--file") args.files.push(resolve(base, argv[++i] ?? ""));
    else if (a === "--slug") args.slug = parseSlug(argv[++i]);
    else if (a === "--out") args.out = resolve(base, argv[++i] ?? "");
    else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else args.names.push(a);
  }
  if (args.slug && args.names.length + args.files.length !== 1) {
    throw new Error("--slug needs exactly one input file");
  }
  if (args.names.length + args.files.length === 0) {
    throw new Error(
      "usage: catalog:import -- <Vendor>/<File>.yaml... [--file <path>]... [--slug <model-slug>] [--force] [--out <dir>]",
    );
  }
  return args;
}

async function load(
  kind: "name" | "file",
  value: string,
): Promise<{ text: string; source: NetBoxSource }> {
  if (kind === "file") {
    return {
      text: await readFile(value, "utf8"),
      source: {
        path: `device-types/${basename(dirname(value))}/${basename(value)}`,
        commit: netbox.commit,
      },
    };
  }
  const path = `device-types/${value}`;
  const url = `https://raw.githubusercontent.com/${netbox.repo}/${netbox.commit}/${path}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
  return { text: await res.text(), source: { path, commit: netbox.commit } };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const jobs = [
    ...args.names.map((value) => ({ kind: "name" as const, value })),
    ...args.files.map((value) => ({ kind: "file" as const, value })),
  ];
  let failed = false;
  for (const job of jobs) {
    try {
      const { text, source } = await load(job.kind, job.value);
      const device = parse(text) as NetBoxDevice;
      const { draft, toCheck } = buildDraft(device, source, rules as VendorRules, {
        slug: args.slug,
      });
      const file = await writeDraft(args.out, draft, { force: args.force });
      console.log(`\nwrote ${file}`);
      console.log("to check:");
      for (const item of toCheck) console.log(`  - ${item}`);
    } catch (e) {
      failed = true;
      console.error(`\n${job.value}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

await main();
