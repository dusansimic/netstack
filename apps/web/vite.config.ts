import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const schemaDir = path.resolve(import.meta.dirname, "../../packages/format/schema");
const schemaFiles = () => readdirSync(schemaDir).filter((f) => f.endsWith(".schema.json"));

/** Publish @netstack/format JSON Schemas at /schema/v1/<file> (their `$id` URLs). */
function publishSchemas(): Plugin {
  return {
    name: "netstack:publish-schemas",
    configureServer(server) {
      server.middlewares.use("/schema/v1/", (req, res, next) => {
        const file = req.url?.replace(/^\//, "").split("?")[0] ?? "";
        if (!schemaFiles().includes(file)) return next();
        res.setHeader("Content-Type", "application/schema+json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(readFileSync(path.join(schemaDir, file)));
      });
    },
    generateBundle() {
      if (this.environment.name !== "client") return;
      for (const file of schemaFiles()) {
        this.emitFile({
          type: "asset",
          fileName: `schema/v1/${file}`,
          source: readFileSync(path.join(schemaDir, file)),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), publishSchemas()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
});
