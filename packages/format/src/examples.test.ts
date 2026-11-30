import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDocument, serializeDocument, validateSchema } from "./index";

const dir = new URL("../examples/", import.meta.url);
function load(text: string) {
  const r = parseDocument(text);
  if (!r.doc) throw new Error("example failed to parse");
  return r.doc;
}

const files = readdirSync(dir).filter((f) => f.endsWith(".netstack.json"));

describe("examples", () => {
  it("finds the examples", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "campus.netstack.json",
        "home.netstack.json",
        "homelab.netstack.json",
      ]),
    );
  });

  describe.each(files)("%s", (file) => {
    const text = readFileSync(new URL(file, dir), "utf8");

    it("is schema-valid", () => {
      const result = validateSchema(JSON.parse(text));
      expect(result.ok ? [] : result.errors).toEqual([]);
    });

    it("round-trips parse -> serialize -> parse", () => {
      const first = load(text);
      const again = load(serializeDocument(first));
      expect(again).toEqual(first);
    });

    it("is stored in canonical serialized form", () => {
      const doc = load(text);
      const once = serializeDocument(doc);
      expect(once).toBe(text);
      expect(serializeDocument(load(once))).toBe(once);
    });
  });

  it("homelab models guests, VLANs and a LAG", () => {
    const doc = load(readFileSync(new URL("homelab.netstack.json", dir), "utf8"));
    expect(doc.devices.filter((d) => d.virtual && d.hostId)).toHaveLength(5);
    expect(doc.networks.map((n) => n.vlanId)).toEqual([10, 20, 30, 40]);
    expect(doc.logicalLinks.find((l) => l.kind === "lag")?.memberLinkIds).toHaveLength(2);
  });

  it("homelab nests hosted guests in their host and the host in the rack", () => {
    const doc = load(readFileSync(new URL("homelab.netstack.json", dir), "utf8"));
    const nodes = new Map(doc.views[0].nodes.map((n) => [n.ref, n]));
    for (const d of doc.devices.filter((x) => x.hostId)) {
      expect(nodes.get(d.id)?.parentRef).toBe(d.hostId);
    }
    expect(nodes.get("pve01")?.parentRef).toBe("rack-a");
  });
});
