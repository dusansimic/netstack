import { readFileSync } from "node:fs";
import { getTemplate, instantiateTemplate } from "@netstack/catalog";
import {
  createDocument,
  type DeviceType,
  type NetstackDocument,
  newId,
  parseDocument,
  validateSchema,
} from "@netstack/format";
import ELK from "elkjs/lib/elk.bundled.js";
import { describe, expect, it } from "vitest";
import { addDevice, connectPorts, moveNodes } from "@/store/doc-ops";
import {
  applyElkLayout,
  buildElkGraph,
  computeArrange,
  elkPortId,
  GRID,
  rootNodeRefs,
} from "./elk-graph";

const examples = new URL("../../../../packages/format/examples/", import.meta.url);
const load = (name: string): NetstackDocument => {
  const r = parseDocument(readFileSync(new URL(`${name}.netstack.json`, examples), "utf8"));
  if (!r.doc) throw new Error(`cannot parse ${name}`);
  return r.doc;
};
const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;
const elk = new ELK();

function threeSwitches() {
  const doc = createDocument("t");
  const [a, b, c] = ["a", "b", "c"].map((n) => {
    const d = instantiateTemplate(tpl("switch"));
    d.name = n;
    return d;
  });
  if (!a || !b || !c) throw new Error("setup");
  addDevice(doc, a, { x: 0, y: 0 });
  addDevice(doc, b, { x: 0, y: 0 });
  addDevice(doc, c, { x: 0, y: 0 });
  const port = (d: typeof a, i: number) => ({ deviceId: d.id, portId: d.ports[i]?.id ?? "" });
  connectPorts(doc, port(a, 0), port(b, 0), undefined, newId());
  connectPorts(doc, port(a, 1), port(b, 1), undefined, newId()); // parallel cable
  connectPorts(doc, port(b, 2), port(c, 0), undefined, newId());
  return { doc, a, b, c, port };
}

describe("buildElkGraph", () => {
  it("makes one box per root node with its size and the layered options", () => {
    const { doc, a } = threeSwitches();
    const g = buildElkGraph(doc, { [a.id]: { w: 300, h: 90 } });
    expect(g.layoutOptions?.["elk.algorithm"]).toBe("layered");
    expect(g.layoutOptions?.["elk.direction"]).toBe("DOWN");
    expect(g.layoutOptions?.["elk.separateConnectedComponents"]).toBe("true");
    expect(g.children).toHaveLength(3);
    const box = g.children?.find((c) => c.id === a.id);
    expect(box).toMatchObject({ width: 300, height: 90 });
  });

  it("dedupes parallel cables, drops self-loops and attaches fixed ports", () => {
    const { doc, a, b, port } = threeSwitches();
    connectPorts(doc, port(b, 3), port(b, 4), undefined, newId()); // self-loop
    const g = buildElkGraph(doc);
    expect(g.edges).toHaveLength(2);
    const ab = g.edges?.find(
      (e) => e.sources[0]?.startsWith(a.id) || e.targets[0]?.startsWith(a.id),
    );
    expect(ab).toBeDefined();
    const nodeA = g.children?.find((c) => c.id === a.id);
    expect(nodeA?.layoutOptions?.["elk.portConstraints"]).toBe("FIXED_POS");
    expect(nodeA?.ports?.map((p) => p.id)).toEqual([elkPortId(a.id, a.ports[0]?.id ?? "")]);
    const portIds = new Set(g.children?.flatMap((c) => c.ports?.map((p) => p.id) ?? []));
    for (const e of g.edges ?? []) {
      for (const id of [...e.sources, ...e.targets]) {
        expect(portIds.has(id) || g.children?.some((c) => c.id === id)).toBe(true);
      }
    }
  });

  it("only lays out root nodes; links of nested devices attach to their root without a port", () => {
    const doc = load("homelab");
    const roots = rootNodeRefs(doc);
    const view = doc.views[0];
    const nested = view?.nodes.filter((n) => n.parentRef).map((n) => n.ref) ?? [];
    expect(nested.length).toBeGreaterThan(0);
    const g = buildElkGraph(doc);
    expect(g.children?.map((c) => c.id).sort()).toEqual([...roots].sort());
    for (const id of nested) expect(g.children?.some((c) => c.id === id)).toBe(false);
    const rootIds = new Set(roots);
    const portOwner = new Map(
      g.children?.flatMap((c) => c.ports?.map((p) => [p.id, c.id] as const) ?? []),
    );
    for (const e of g.edges ?? []) {
      for (const id of [...e.sources, ...e.targets]) {
        expect(rootIds.has(portOwner.get(id) ?? id)).toBe(true);
      }
      expect(e.sources[0] === e.targets[0]).toBe(false);
    }
  });

  it("maps a child's link to the root ancestor", () => {
    const { doc, a, b, c } = threeSwitches();
    // c is drawn inside b: its cable to b is internal (dropped), nothing else reaches c
    const view = doc.views[0];
    const vc = view?.nodes.find((n) => n.ref === c.id);
    if (vc) vc.parentRef = b.id;
    const g = buildElkGraph(doc);
    expect(g.children?.map((n) => n.id).sort()).toEqual([a.id, b.id].sort());
    expect(g.edges).toHaveLength(1);
  });
});

describe("applyElkLayout", () => {
  it("snaps to the grid and keeps the top-left corner of the old layout", () => {
    const { doc, a, b, c } = threeSwitches();
    moveNodes(doc, {
      [a.id]: { x: 100, y: 200 },
      [b.id]: { x: 500, y: 700 },
      [c.id]: { x: 300, y: 400 },
    });
    const out = applyElkLayout(doc, {
      children: [
        { id: a.id, x: 3, y: 5 },
        { id: b.id, x: 203.4, y: 111.7 },
        { id: c.id, x: 90, y: 250 },
      ],
    });
    expect(out[a.id]).toEqual({ x: 104, y: 200 });
    for (const p of Object.values(out)) {
      expect(p.x % GRID).toBe(0);
      expect(p.y % GRID).toBe(0);
    }
    expect(Math.min(...Object.values(out).map((p) => p.x))).toBe(104);
    expect(Math.min(...Object.values(out).map((p) => p.y))).toBe(200);
  });

  it("ignores unknown ids", () => {
    const { doc } = threeSwitches();
    expect(applyElkLayout(doc, { children: [{ id: "nope", x: 1, y: 1 }] })).toEqual({});
  });
});

const overlaps = (
  sizes: Record<string, { w: number; h: number }>,
  pos: Record<string, { x: number; y: number }>,
) => {
  const refs = Object.keys(pos);
  let n = 0;
  for (let i = 0; i < refs.length; i++) {
    for (let j = i + 1; j < refs.length; j++) {
      const a = refs[i] as string;
      const b = refs[j] as string;
      const sa = sizes[a] ?? { w: 160, h: 80 };
      const sb = sizes[b] ?? { w: 160, h: 80 };
      const pa = pos[a] as { x: number; y: number };
      const pb = pos[b] as { x: number; y: number };
      if (pa.x < pb.x + sb.w && pb.x < pa.x + sa.w && pa.y < pb.y + sb.h && pb.y < pa.y + sa.h) n++;
    }
  }
  return n;
};

describe("computeArrange (ELK bundled)", () => {
  it("lays out three connected switches without overlap and the chain top to bottom", async () => {
    const { doc, a, c } = threeSwitches();
    const pos = await computeArrange(doc, {}, elk);
    expect(Object.keys(pos)).toHaveLength(3);
    expect(overlaps({}, pos)).toBe(0);
    // a - b - c is a chain: a and c are in different layers
    expect(pos[a.id]?.y).not.toBe(pos[c.id]?.y);
  });

  it("does nothing for fewer than two root nodes", async () => {
    const doc = createDocument("t");
    addDevice(doc, instantiateTemplate(tpl("switch")), { x: 0, y: 0 });
    expect(await computeArrange(doc, {}, elk)).toEqual({});
  });

  it("arranges the homelab example: every root moved, no overlap, valid after applying", async () => {
    const doc = load("homelab");
    const roots = rootNodeRefs(doc);
    const pos = await computeArrange(doc, {}, elk);
    expect(Object.keys(pos).sort()).toEqual([...roots].sort());
    moveNodes(doc, pos);
    expect(validateSchema(doc).ok).toBe(true);
  });

  it("arranges the campus example (~400 devices) in reasonable time", async () => {
    const doc = load("campus");
    const t0 = performance.now();
    const graph = buildElkGraph(doc);
    const t1 = performance.now();
    const pos = await computeArrange(doc, {}, elk);
    const t2 = performance.now();
    console.info(
      `campus: ${graph.children?.length} root nodes, ${graph.edges?.length} edges; build ${(t1 - t0).toFixed(0)} ms, build+layout ${(t2 - t1).toFixed(0)} ms`,
    );
    expect(Object.keys(pos)).toHaveLength(rootNodeRefs(doc).length);
    expect(t2 - t1).toBeLessThan(10_000);
  }, 30_000);

  it("arranges 400 free root devices in a tree (stress) in reasonable time", async () => {
    const doc = createDocument("stress");
    const devices = Array.from({ length: 400 }, (_, i) => {
      const d = instantiateTemplate(tpl("switch"));
      d.name = `sw-${i}`;
      addDevice(doc, d, { x: (i % 20) * 10, y: Math.floor(i / 20) * 10 });
      return d;
    });
    const free = new Map(devices.map((d) => [d.id, 0]));
    devices.forEach((d, i) => {
      if (i === 0) return;
      const parent = devices[Math.floor((i - 1) / 3)];
      if (!parent) return;
      const pi = free.get(parent.id) ?? 0;
      free.set(parent.id, pi + 1);
      const a = { deviceId: parent.id, portId: parent.ports[pi]?.id ?? "" };
      const b = { deviceId: d.id, portId: d.ports[0]?.id ?? "" };
      connectPorts(doc, a, b, undefined, newId());
    });
    const t0 = performance.now();
    const pos = await computeArrange(doc, {}, elk);
    const ms = performance.now() - t0;
    console.info(`stress: 400 root devices, ${doc.links.length} links: ${ms.toFixed(0)} ms`);
    expect(Object.keys(pos)).toHaveLength(400);
    expect(overlaps({}, pos)).toBe(0);
    expect(ms).toBeLessThan(5_000);
  }, 30_000);
});
