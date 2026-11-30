#!/usr/bin/env node
// Stable per-checkout dev port: hash(repo root path) -> 5200..5999.
// Override by setting NETSTACK_WEB_PORT in mise.local.toml (gitignored).
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hash = createHash("sha256").update(root).digest();
const port = 5200 + (hash.readUInt32BE(0) % 800);
process.stdout.write(String(port));
