import { getTemplate } from "@netstack/catalog";
import {
  createDocument,
  type Device,
  type DeviceType,
  type Link,
  validateSchema,
} from "@netstack/format";
import { describe, expect, it } from "vitest";
import {
  capabilityFlagPatch,
  categoriesForMedium,
  deviceFieldPatch,
  deviceFormValues,
  isIpv4,
  isIpv6,
  isUri,
  linkFieldPatch,
  linkFormValues,
  NONE,
  parseTags,
  validateDeviceField,
  validateLinkField,
} from "./fields";

const device = (over: Partial<Device> = {}): Device => ({
  id: "d1",
  name: "core",
  category: "switch-l2",
  ports: [],
  portGroups: [],
  ...over,
});
const link = (over: Partial<Link> = {}): Link => ({
  id: "l1",
  a: { deviceId: "d1", portId: "p1" },
  b: { deviceId: "d2", portId: "p2" },
  ...over,
});

describe("address validators", () => {
  it("ipv4", () => {
    for (const ok of ["0.0.0.0", "10.0.0.2", "192.168.1.255", "255.255.255.255"])
      expect(isIpv4(ok)).toBe(true);
    for (const bad of [
      "",
      "10.0.0",
      "10.0.0.256",
      "10.0.0.2.1",
      "01.2.3.4",
      "a.b.c.d",
      " 10.0.0.2",
      "10.0.0.2/24",
    ])
      expect(isIpv4(bad)).toBe(false);
  });
  it("ipv6", () => {
    for (const ok of ["::1", "fd00::2", "2001:db8::ff00:42:8329", "::ffff:10.0.0.1"])
      expect(isIpv6(ok)).toBe(true);
    for (const bad of [
      "",
      "10.0.0.2",
      "fd00",
      "gggg::1",
      "fd00::2/64",
      "fd00:::2",
      "[::1]",
      "fe80::1%eth0",
    ])
      expect(isIpv6(bad)).toBe(false);
  });
  it("uri", () => {
    for (const ok of ["https://10.0.0.2", "http://router.lan:8080/admin", "ssh://root@host"])
      expect(isUri(ok)).toBe(true);
    for (const bad of ["", "10.0.0.2", "router.lan", "http://", "https://a b"])
      expect(isUri(bad)).toBe(false);
  });
});

describe("device fields", () => {
  it("validates required name and management addresses", () => {
    expect(validateDeviceField("name", "  ")).toBe("Name is required");
    expect(validateDeviceField("name", "core")).toBeUndefined();
    expect(validateDeviceField("mgmtIpv4", "10.0.0.256")).toMatch(/IPv4/);
    expect(validateDeviceField("mgmtIpv4", "")).toBeUndefined();
    expect(validateDeviceField("mgmtIpv6", "nope")).toMatch(/IPv6/);
    expect(validateDeviceField("mgmtUrl", "nope")).toMatch(/URL/);
    expect(validateDeviceField("notes", "anything")).toBeUndefined();
  });

  it("form values reflect the device and display mode", () => {
    const v = deviceFormValues(
      device({ hostname: "core.lan", mgmt: { ipv4: "10.0.0.2" }, tags: ["a", "b"], notes: "n" }),
      "compact",
    );
    expect(v).toMatchObject({
      name: "core",
      hostname: "core.lan",
      mgmtIpv4: "10.0.0.2",
      mgmtIpv6: "",
      tags: "a, b",
      notes: "n",
      category: "switch-l2",
      display: "compact",
    });
  });

  it("patches are null for invalid or unchanged values", () => {
    expect(deviceFieldPatch(device(), "name", "core")).toBeNull();
    expect(deviceFieldPatch(device(), "name", " core ")).toBeNull();
    expect(deviceFieldPatch(device(), "name", "")).toBeNull();
    expect(deviceFieldPatch(device(), "mgmtIpv4", "999.1.1.1")).toBeNull();
    expect(deviceFieldPatch(device(), "hostname", "")).toBeNull();
    expect(deviceFieldPatch(device({ tags: ["a", "b"] }), "tags", "a,  b")).toBeNull();
    expect(deviceFieldPatch(device(), "category", "switch-l2")).toBeNull();
  });

  it("patches trim, and empty strings remove optional properties", () => {
    expect(deviceFieldPatch(device(), "name", " edge ")).toEqual({ name: "edge" });
    expect(deviceFieldPatch(device(), "hostname", " h.lan")).toEqual({ hostname: "h.lan" });
    expect(deviceFieldPatch(device({ hostname: "h" }), "hostname", "")).toEqual({
      hostname: undefined,
    });
    expect(deviceFieldPatch(device(), "category", "router")).toEqual({ category: "router" });
    expect(deviceFieldPatch(device(), "notes", "line1\nline2 ")).toEqual({
      notes: "line1\nline2 ",
    });
  });

  it("management fields merge into mgmt and drop it when empty", () => {
    const d = device({ mgmt: { ipv4: "10.0.0.2" } });
    expect(deviceFieldPatch(d, "mgmtIpv6", "fd00::2")).toEqual({
      mgmt: { ipv4: "10.0.0.2", ipv6: "fd00::2" },
    });
    expect(deviceFieldPatch(d, "mgmtIpv4", "")).toEqual({ mgmt: undefined });
    expect(deviceFieldPatch(d, "mgmtIpv4", "10.0.0.3")).toEqual({ mgmt: { ipv4: "10.0.0.3" } });
  });

  it("tags are split, trimmed and deduplicated", () => {
    expect(parseTags("a, b,,a ,  c")).toEqual(["a", "b", "c"]);
    expect(deviceFieldPatch(device(), "tags", "x, y")).toEqual({ tags: ["x", "y"] });
    expect(deviceFieldPatch(device({ tags: ["x"] }), "tags", " , ")).toEqual({ tags: undefined });
  });

  it("every accepted value keeps the document schema-valid", () => {
    const doc = createDocument("T");
    const base = { ...(getTemplate("generic/switch") as DeviceType), id: "ignored" };
    const dev: Device = { ...device(), ports: base.ports, portGroups: base.portGroups };
    doc.devices.push(dev);
    doc.views[0].nodes.push({ ref: dev.id, x: 0, y: 0 });
    const inputs: [Parameters<typeof deviceFieldPatch>[1], string][] = [
      ["name", "edge"],
      ["hostname", "edge.lan"],
      ["vendor", "Acme"],
      ["model", "X1"],
      ["serial", "S1"],
      ["assetTag", "A1"],
      ["mgmtIpv4", "10.0.0.2"],
      ["mgmtIpv6", "fd00::2"],
      ["mgmtIpv6", "::ffff:10.0.0.1"],
      ["mgmtUrl", "https://10.0.0.2"],
      ["tags", "a, b"],
      ["notes", "n"],
      ["category", "router"],
    ];
    let current = dev;
    for (const [field, raw] of inputs) {
      const patch = deviceFieldPatch(current, field, raw);
      expect(patch, `${field}=${raw}`).not.toBeNull();
      const next: Device = { ...current, ...patch };
      for (const [k, v] of Object.entries(patch ?? {}))
        if (v === undefined) delete (next as unknown as Record<string, unknown>)[k];
      current = next;
      doc.devices[0] = current;
      expect(validateSchema(doc).ok, `${field}=${raw}`).toBe(true);
    }
  });
});

describe("capability fields", () => {
  it("sets a flag and removes the key when unchecked", () => {
    expect(capabilityFlagPatch(device(), "controller", true)).toEqual({
      capabilities: { controller: true },
    });
    const d = device({ capabilities: { layer3: true, controller: true } });
    expect(capabilityFlagPatch(d, "controller", false)).toEqual({ capabilities: { layer3: true } });
    expect(capabilityFlagPatch(d, "controller", true)).toBeNull();
    expect(capabilityFlagPatch(d, "nvr", false)).toBeNull();
  });

  it("drops the empty capabilities object", () => {
    const d = device({ capabilities: { wireless: true } });
    expect(capabilityFlagPatch(d, "wireless", false)).toEqual({ capabilities: undefined });
  });

  it("treats a stored false as unchecked", () => {
    const d = device({ capabilities: { managed: false } });
    expect(capabilityFlagPatch(d, "managed", false)).toBeNull();
    expect(capabilityFlagPatch(d, "managed", true)).toEqual({ capabilities: { managed: true } });
  });

  it("edits the PoE budget and keeps the other flags", () => {
    const d = device({ capabilities: { managed: true } });
    expect(deviceFieldPatch(d, "poeBudgetW", " 120 ")).toEqual({
      capabilities: { managed: true, poeBudgetW: 120 },
    });
    expect(deviceFieldPatch(d, "poeBudgetW", "0")).toEqual({
      capabilities: { managed: true, poeBudgetW: 0 },
    });
  });

  it("empty PoE budget removes the key (and the object when empty)", () => {
    expect(
      deviceFieldPatch(device({ capabilities: { poeBudgetW: 60 } }), "poeBudgetW", ""),
    ).toEqual({ capabilities: undefined });
    expect(
      deviceFieldPatch(
        device({ capabilities: { managed: true, poeBudgetW: 60 } }),
        "poeBudgetW",
        "",
      ),
    ).toEqual({ capabilities: { managed: true } });
    expect(deviceFieldPatch(device(), "poeBudgetW", "")).toBeNull();
  });

  it("rejects a negative or non-numeric PoE budget", () => {
    expect(validateDeviceField("poeBudgetW", "-1")).toBeDefined();
    expect(validateDeviceField("poeBudgetW", "abc")).toBeDefined();
    expect(validateDeviceField("poeBudgetW", "")).toBeUndefined();
    expect(deviceFieldPatch(device(), "poeBudgetW", "-5")).toBeNull();
    expect(deviceFieldPatch(device(), "poeBudgetW", "x")).toBeNull();
  });
});

describe("link fields", () => {
  const cabled = link({ cable: { medium: "copper", category: "cat6", lengthM: 2 } });

  it("form values", () => {
    expect(linkFormValues(cabled)).toMatchObject({
      medium: "copper",
      category: "cat6",
      lengthM: "2",
      color: "",
    });
    expect(linkFormValues(link())).toMatchObject({ medium: NONE, category: NONE, lengthM: "" });
  });

  it("validates length, speed and color", () => {
    expect(validateLinkField("lengthM", "0")).toBeDefined();
    expect(validateLinkField("lengthM", "-1")).toBeDefined();
    expect(validateLinkField("lengthM", "abc")).toBeDefined();
    expect(validateLinkField("lengthM", "2.5")).toBeUndefined();
    expect(validateLinkField("lengthM", "")).toBeUndefined();
    expect(validateLinkField("negotiatedSpeedMbps", "2.5")).toBeDefined();
    expect(validateLinkField("negotiatedSpeedMbps", "1000")).toBeUndefined();
    expect(validateLinkField("color", "blue")).toBeDefined();
    expect(validateLinkField("color", "#3b82f6")).toBeUndefined();
    expect(validateLinkField("color", "#fff")).toBeUndefined();
  });

  it("edits one cable property at a time", () => {
    expect(linkFieldPatch(cabled, "category", "cat6a")).toEqual({
      cable: { medium: "copper", category: "cat6a", lengthM: 2 },
    });
    expect(linkFieldPatch(cabled, "lengthM", "5")).toEqual({
      cable: { medium: "copper", category: "cat6", lengthM: 5 },
    });
    expect(linkFieldPatch(cabled, "lengthM", "")).toEqual({
      cable: { medium: "copper", category: "cat6" },
    });
    expect(linkFieldPatch(cabled, "color", "#3b82f6")).toEqual({
      cable: { medium: "copper", category: "cat6", lengthM: 2, color: "#3b82f6" },
    });
    expect(linkFieldPatch(cabled, "cableLabel", "uplink")).toEqual({
      cable: { medium: "copper", category: "cat6", lengthM: 2, label: "uplink" },
    });
    expect(linkFieldPatch(cabled, "category", NONE)).toEqual({
      cable: { medium: "copper", lengthM: 2 },
    });
  });

  it("changing the medium drops a category that does not fit it", () => {
    expect(linkFieldPatch(cabled, "medium", "fiber-sm")).toEqual({
      cable: { medium: "fiber-sm", lengthM: 2 },
    });
    expect(
      linkFieldPatch(
        link({ cable: { medium: "fiber-sm", category: "os2" } }),
        "medium",
        "fiber-mm",
      ),
    ).toEqual({
      cable: { medium: "fiber-mm", category: "os2" },
    });
    expect(linkFieldPatch(link(), "medium", "dac")).toEqual({ cable: { medium: "dac" } });
    expect(linkFieldPatch(cabled, "medium", NONE)).toEqual({ cable: undefined });
    expect(linkFieldPatch(link(), "medium", NONE)).toBeNull();
  });

  it("null for invalid, unchanged or cable-less edits", () => {
    expect(linkFieldPatch(cabled, "lengthM", "abc")).toBeNull();
    expect(linkFieldPatch(cabled, "lengthM", "2")).toBeNull();
    expect(linkFieldPatch(cabled, "category", "cat6")).toBeNull();
    expect(linkFieldPatch(cabled, "medium", "copper")).toBeNull();
    expect(linkFieldPatch(link(), "lengthM", "3")).toBeNull();
    expect(linkFieldPatch(link(), "category", "cat6")).toBeNull();
    expect(linkFieldPatch(cabled, "color", "red")).toBeNull();
  });

  it("negotiated speed and notes live on the link", () => {
    expect(linkFieldPatch(link(), "negotiatedSpeedMbps", "2500")).toEqual({
      negotiatedSpeedMbps: 2500,
    });
    expect(linkFieldPatch(link({ negotiatedSpeedMbps: 1000 }), "negotiatedSpeedMbps", "")).toEqual({
      negotiatedSpeedMbps: undefined,
    });
    expect(linkFieldPatch(link(), "notes", "patched")).toEqual({ notes: "patched" });
    expect(linkFieldPatch(link({ notes: "x" }), "notes", "")).toEqual({ notes: undefined });
  });

  it("offers grades that fit the medium", () => {
    expect(categoriesForMedium("copper")).toContain("cat6");
    expect(categoriesForMedium("copper")).not.toContain("os2");
    expect(categoriesForMedium("fiber-sm")).toEqual(["om3", "om4", "om5", "os2"]);
    expect(categoriesForMedium("dac")).toContain("cat6");
  });
});
