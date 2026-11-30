import { getTemplate, instantiateTemplate } from "@netstack/catalog";
import { createDocument, type DeviceType, type Problem } from "@netstack/format";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorStore, type EditorStore } from "./editor-store";
import {
  attachProblemsRunner,
  groupProblems,
  ruleFor,
  selectionForProblem,
  summarizeProblems,
} from "./problems";

const p = (code: string, severity: Problem["severity"], entityIds: string[] = []): Problem => ({
  code,
  severity,
  message: `${code} message`,
  entityIds,
});

describe("groupProblems / summarizeProblems", () => {
  const problems = [
    p("SEM201", "info"),
    p("SEM101", "warning"),
    p("SEM003", "error"),
    p("SEM102", "warning"),
  ];

  it("orders groups errors, warnings, info and drops empty ones", () => {
    expect(groupProblems(problems).map((g) => [g.severity, g.problems.map((x) => x.code)])).toEqual(
      [
        ["error", ["SEM003"]],
        ["warning", ["SEM101", "SEM102"]],
        ["info", ["SEM201"]],
      ],
    );
    expect(groupProblems([p("SEM201", "info")]).map((g) => g.severity)).toEqual(["info"]);
    expect(groupProblems([])).toEqual([]);
  });

  it("status: errors beat warnings; info alone is still valid", () => {
    expect(summarizeProblems(problems)).toEqual({
      errors: 1,
      warnings: 2,
      infos: 1,
      status: "error",
    });
    expect(summarizeProblems(problems.slice(0, 2)).status).toBe("warning");
    expect(summarizeProblems([p("SEM201", "info")]).status).toBe("valid");
    expect(summarizeProblems([]).status).toBe("valid");
  });

  it("ruleFor resolves titles for tooltips", () => {
    expect(ruleFor("SEM101")?.title).toBe("Incompatible connectors");
    expect(ruleFor("NOPE")).toBeUndefined();
  });
});

describe("selectionForProblem", () => {
  const doc = {
    devices: [{ id: "d1" }, { id: "d2" }],
    links: [{ id: "l1" }],
    logicalLinks: [{ id: "ll1" }],
    groups: [{ id: "g1" }],
  } as unknown as Parameters<typeof selectionForProblem>[0];
  it("keeps device and link ids only, without duplicates", () => {
    expect(
      selectionForProblem(doc, { entityIds: ["l1", "d1", "d1", "port", "gone", "d2"] }),
    ).toEqual({
      deviceIds: ["d1", "d2"],
      linkIds: ["l1"],
      logicalLinkIds: [],
      groupIds: [],
    });
    expect(selectionForProblem(doc, { entityIds: [] })).toEqual({
      deviceIds: [],
      linkIds: [],
      logicalLinkIds: [],
      groupIds: [],
    });
  });
  it("resolves logical link ids", () => {
    expect(selectionForProblem(doc, { entityIds: ["ll1", "d1"] })).toEqual({
      deviceIds: ["d1"],
      linkIds: [],
      logicalLinkIds: ["ll1"],
      groupIds: [],
    });
  });
  it("resolves group ids (a rack named in a problem)", () => {
    expect(selectionForProblem(doc, { entityIds: ["g1", "d2"] })).toEqual({
      deviceIds: ["d2"],
      linkIds: [],
      logicalLinkIds: [],
      groupIds: ["g1"],
    });
  });
});

describe("attachProblemsRunner", () => {
  let store: EditorStore;
  let dispose: () => void;
  const tpl = (id: string) => getTemplate(`generic/${id}`) as DeviceType;

  /** Template variant of the switch preset with explicit RJ45/SFP+ counts. */
  function sizedSwitch(template: DeviceType, rj45: number, sfp: number): DeviceType {
    const d = instantiateTemplate(template, { portCounts: { rj45, sfp } });
    return { ...template, ports: d.ports, portGroups: d.portGroups };
  }
  const codes = () => store.getState().ui.problems.map((x) => x.code);

  beforeEach(() => {
    vi.useFakeTimers();
    store = createEditorStore(createDocument("T"));
    dispose = attachProblemsRunner(store);
  });
  afterEach(() => {
    dispose();
    vi.useRealTimers();
  });

  it("validates immediately on attach", () => {
    dispose();
    const s = createEditorStore(createDocument("T"));
    const d = s.getState().addDevice(tpl("switch"), { x: 0, y: 0 });
    expect(d).toBeTruthy();
    expect(s.getState().ui.problems).toEqual([]);
    dispose = attachProblemsRunner(s);
    expect(s.getState().ui.problems.map((x) => x.code)).toEqual(["SEM201"]); // device without links
  });

  it("debounces document changes by 300 ms and coalesces bursts", () => {
    store.getState().addDevice(tpl("switch"), { x: 0, y: 0 });
    expect(codes()).toEqual([]);
    vi.advanceTimersByTime(299);
    expect(codes()).toEqual([]);
    store.getState().addDevice(tpl("router"), { x: 300, y: 0 }); // restarts the timer
    vi.advanceTimersByTime(299);
    expect(codes()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(codes()).toEqual(["SEM201", "SEM201"]);
  });

  it("does not re-run for viewport-only changes", () => {
    store.getState().setViewport({ x: 5, y: 5, zoom: 1 });
    store.getState().setProblems([p("SEM999", "info")]);
    vi.advanceTimersByTime(1000);
    expect(codes()).toEqual(["SEM999"]);
  });

  it("flags a connector mismatch as SEM101 and clears it after undo", () => {
    const sw = store.getState().addDevice(sizedSwitch(tpl("switch"), 24, 4), { x: 0, y: 0 });
    const rt = store.getState().addDevice(tpl("router"), { x: 300, y: 0 });
    const port = (deviceId: string, name: string) => {
      const found = store
        .getState()
        .doc.devices.find((d) => d.id === deviceId)
        ?.ports.find((x) => x.name === name);
      if (!found) throw new Error(name);
      return { deviceId, portId: found.id };
    };
    store.getState().connectPorts(port(rt, "LAN1"), port(sw, "SFP+1"));
    vi.advanceTimersByTime(300);
    expect(codes()).toContain("SEM101");
    store.getState().undo();
    vi.advanceTimersByTime(300);
    expect(codes()).not.toContain("SEM101");
  });

  it("a different document is validated without delay", () => {
    const other = createDocument("Other");
    const d = createEditorStore(other).getState().doc; // fresh id
    store.getState().addDevice(tpl("switch"), { x: 0, y: 0 });
    store.getState().loadDocument(d);
    expect(codes()).toEqual([]);
    expect(store.getState().ui.problems).toEqual([]);
  });

  it("dispose stops pending runs", () => {
    store.getState().addDevice(tpl("switch"), { x: 0, y: 0 });
    dispose();
    vi.advanceTimersByTime(1000);
    expect(codes()).toEqual([]);
  });
});
