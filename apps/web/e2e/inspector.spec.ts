import { expect, type Page, test } from "@playwright/test";
import {
  addDevice,
  clickNodeBody,
  connect,
  getDoc,
  getState,
  newDocument,
  ROUTER,
  SWITCH,
  selectedDevices,
} from "./helpers";

const choose = async (page: Page, triggerTestId: string, option: string) => {
  await page.getByTestId(triggerTestId).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};

test.describe("inspector: document panel", () => {
  test("shows document details and counts while nothing is selected", async ({ page }) => {
    await newDocument(page);
    const panel = page.getByTestId("inspector-document");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("doc-panel-name")).toHaveValue("Untitled");
    await expect(page.getByTestId("stat-devices")).toHaveText("0");
    await expect(page.getByTestId("doc-generator")).toContainText("netstack-web");
    await expect(page.getByTestId("doc-created")).toContainText("ago");

    await addDevice(page, SWITCH);
    await addDevice(page, ROUTER);
    await page.keyboard.press("Escape"); // clear the selection of the new device
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("stat-devices")).toHaveText("2");
    await expect(page.getByTestId("stat-links")).toHaveText("0");
    await expect(page.getByTestId("stat-logical")).toHaveText("0");
  });

  test("relative times have an absolute tooltip", async ({ page }) => {
    await newDocument(page);
    await page.getByTestId("doc-updated").hover();
    await expect(page.getByRole("tooltip").first()).toContainText(/\d{4}/);
  });

  test("renaming and describing the document from the panel", async ({ page }) => {
    await newDocument(page);
    await page.getByTestId("doc-panel-name").fill("Home lab");
    await page.getByTestId("doc-panel-name").press("Enter");
    await expect(page.getByTestId("doc-name")).toHaveValue("Home lab");
    await page.getByTestId("doc-panel-description").fill("Rack in the basement");
    await page.getByTestId("doc-panel-description").blur();
    await expect
      .poll(async () => (await getDoc(page)).document)
      .toMatchObject({ name: "Home lab", description: "Rack in the basement" });

    // an empty name is refused and nothing is written
    await page.getByTestId("doc-panel-name").fill("");
    await page.getByTestId("doc-panel-name").blur();
    await expect(page.getByTestId("doc-panel-name-error")).toHaveText("Name is required");
    expect((await getDoc(page)).document.name).toBe("Home lab");
  });
});

test.describe("inspector: device", () => {
  test("editing the name updates the canvas and the document, as one history entry", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    await expect(page.getByTestId("inspector-device")).toBeVisible();
    const name = page.getByTestId("inspector-name");
    await expect(name).toHaveValue("switch-1");

    await name.fill("");
    await name.pressSequentially("core-sw");
    // typing alone writes nothing
    expect((await getDoc(page)).devices[0]?.name).toBe("switch-1");
    await name.press("Enter");

    await expect.poll(async () => (await getDoc(page)).devices[0]?.name).toBe("core-sw");
    await expect(page.getByTestId(`device-node-${sw.id}`).locator(".ns-name")).toHaveText(
      "core-sw",
    );

    // one undo reverts the whole rename (not one step per keystroke) ...
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).devices[0]?.name).toBe("switch-1");
    await expect(name).toHaveValue("switch-1"); // ... and the form follows the document
    await expect(page.getByTestId(`device-node-${sw.id}`).locator(".ns-name")).toHaveText(
      "switch-1",
    );
    expect((await getDoc(page)).devices).toHaveLength(1);
    await page.getByTestId("toolbar-redo").click();
    await expect(name).toHaveValue("core-sw");
  });

  test("Features: toggling Controller writes capabilities and is undoable", async ({ page }) => {
    await newDocument(page);
    await addDevice(page, SWITCH);
    const controller = page.getByTestId("inspector-cap-controller");
    await expect(controller).not.toBeChecked();
    await controller.check();
    await expect
      .poll(async () => (await getDoc(page)).devices[0]?.capabilities)
      .toMatchObject({ controller: true });

    const budget = page.getByTestId("inspector-poeBudgetW");
    await budget.fill("-3");
    await budget.blur();
    await expect(page.getByTestId("inspector-poeBudgetW-error")).toBeVisible();
    await budget.fill("120");
    await budget.press("Enter");
    await expect
      .poll(async () => (await getDoc(page)).devices[0]?.capabilities)
      .toMatchObject({ controller: true, poeBudgetW: 120 });

    await controller.uncheck();
    await expect
      .poll(async () => (await getDoc(page)).devices[0]?.capabilities)
      .not.toHaveProperty("controller");
    expect((await getDoc(page)).devices[0]?.capabilities?.poeBudgetW).toBe(120);

    await page.getByTestId("toolbar-undo").click();
    await expect(controller).toBeChecked();
    expect((await getDoc(page)).devices[0]?.capabilities?.controller).toBe(true);
  });

  test("commits on blur and Esc restores the document value", async ({ page }) => {
    await newDocument(page);
    await addDevice(page, SWITCH);
    const host = page.getByTestId("inspector-hostname");
    await host.fill("core.lan");
    await page.getByTestId("inspector-vendor").focus(); // blur by moving focus
    await expect.poll(async () => (await getDoc(page)).devices[0]?.hostname).toBe("core.lan");

    await host.fill("other.lan");
    await host.press("Escape");
    await expect(host).toHaveValue("core.lan");
    await host.blur();
    expect((await getDoc(page)).devices[0]?.hostname).toBe("core.lan");
    // Esc inside a field does not clear the selection
    expect(await selectedDevices(page)).toHaveLength(1);
  });

  test("a required name and an invalid IPv4 show inline errors and never reach the document", async ({
    page,
  }) => {
    await newDocument(page);
    await addDevice(page, SWITCH);

    const name = page.getByTestId("inspector-name");
    await name.fill("   ");
    await name.press("Enter");
    await expect(page.getByTestId("inspector-name-error")).toHaveText("Name is required");
    expect((await getDoc(page)).devices[0]?.name).toBe("switch-1");

    const ip = page.getByTestId("inspector-mgmtIpv4");
    await ip.fill("300.1.1.1");
    await ip.press("Enter");
    await expect(page.getByTestId("inspector-mgmtIpv4-error")).toContainText("IPv4");
    await expect(ip).toHaveAttribute("aria-invalid", "true");
    expect((await getDoc(page)).devices[0]?.mgmt).toBeUndefined();

    await ip.fill("10.0.0.2");
    await ip.press("Enter");
    await expect(page.getByTestId("inspector-mgmtIpv4-error")).toHaveCount(0);
    await expect
      .poll(async () => (await getDoc(page)).devices[0]?.mgmt)
      .toEqual({ ipv4: "10.0.0.2" });

    const v6 = page.getByTestId("inspector-mgmtIpv6");
    await v6.fill("not-an-ip");
    await v6.press("Enter");
    await expect(page.getByTestId("inspector-mgmtIpv6-error")).toContainText("IPv6");
    const url = page.getByTestId("inspector-mgmtUrl");
    await url.fill("10.0.0.2");
    await url.press("Enter");
    await expect(page.getByTestId("inspector-mgmtUrl-error")).toContainText("URL");
    expect((await getDoc(page)).devices[0]?.mgmt).toEqual({ ipv4: "10.0.0.2" });

    await v6.fill("fd00::2");
    await v6.press("Enter");
    await expect.poll(async () => (await getDoc(page)).devices[0]?.mgmt?.ipv6).toBe("fd00::2");
    await url.fill("https://10.0.0.2");
    await url.press("Enter");
    await expect
      .poll(async () => (await getDoc(page)).devices[0]?.mgmt)
      .toEqual({ ipv4: "10.0.0.2", ipv6: "fd00::2", url: "https://10.0.0.2" });
  });

  test("hardware, tags and notes fields are written to the device", async ({ page }) => {
    await newDocument(page);
    await addDevice(page, SWITCH);
    const set = async (testId: string, value: string) => {
      const field = page.getByTestId(testId);
      await field.fill(value);
      await field.blur();
    };
    await set("inspector-vendor", "Acme");
    await set("inspector-model", "X-100");
    await set("inspector-serial", "SN-42");
    await set("inspector-assetTag", "AT-7");
    await set("inspector-tags", "core, rack-a, core");
    await set("inspector-notes", "line one\nline two");
    await expect
      .poll(async () => (await getDoc(page)).devices[0])
      .toMatchObject({
        vendor: "Acme",
        model: "X-100",
        serial: "SN-42",
        assetTag: "AT-7",
        tags: ["core", "rack-a"],
        notes: "line one\nline two",
      });
    // clearing removes the property again
    await set("inspector-vendor", "");
    await expect.poll(async () => (await getDoc(page)).devices[0]).not.toHaveProperty("vendor");
  });

  test("category and display mode selects", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    await choose(page, "inspector-category", "router");
    await expect.poll(async () => (await getDoc(page)).devices[0]?.category).toBe("router");
    await expect(page.getByTestId(`device-node-${sw.id}`).locator(".ns-cat")).toHaveText("router");

    await choose(page, "inspector-display", "icon");
    await expect(page.getByTestId(`device-node-${sw.id}`)).toHaveAttribute("data-simple", "true");
    await expect.poll(async () => (await getDoc(page)).views[0]?.nodes[0]?.display).toBe("icon");
    await choose(page, "inspector-display", "faceplate");
    await expect(page.getByTestId(`device-node-${sw.id}`)).toHaveAttribute("data-simple", "false");
  });

  test("ports table lists every port; peers are links that select the other device", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    const link = await connect(page, rt, "LAN1", sw, "1");
    await clickNodeBody(page, sw.id);
    await expect.poll(() => selectedDevices(page)).toEqual([sw.id]);

    await expect(page.getByTestId("ports-table").locator("tbody tr")).toHaveCount(8);
    const used = link.b.portId;
    await expect(page.getByTestId(`port-peer-${used}`)).toHaveText("router-1:LAN1");
    const free = sw.ports.find((p) => p.id !== used);
    await expect(page.getByTestId(`port-row-${free?.id}`)).toContainText("— free —");

    await page.getByTestId(`port-peer-${used}`).click();
    await expect.poll(() => selectedDevices(page)).toEqual([rt.id]);
    await expect(page.getByTestId("inspector-name")).toHaveValue("router-1");
    await expect(page.getByTestId(`port-peer-${link.a.portId}`)).toHaveText("switch-1:1");
  });

  test("duplicate and delete buttons in the device header", async ({ page }) => {
    await newDocument(page);
    await addDevice(page, SWITCH);
    await page.getByTestId("inspector-duplicate").click();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    await expect(page.getByTestId("inspector-name")).toHaveValue("switch-1-copy");
    await page.getByTestId("inspector-delete").click();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    await expect(page.getByTestId("inspector-document")).toBeVisible();
  });
});

test.describe("inspector: cable", () => {
  test("a new cable is selected with its inferred defaults and a review callout", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    const link = await connect(page, rt, "LAN1", sw, "1");

    await expect(page.getByTestId("inspector-link")).toBeVisible();
    await expect(page.getByTestId("new-cable-callout")).toBeVisible();
    expect((await getState(page)).selection.linkIds).toEqual([link.id]);
    expect((await getState(page)).newLinkId).toBe(link.id);
    await expect(page.getByTestId("link-medium")).toContainText("copper");
    await expect(page.getByTestId("link-category")).toContainText("cat6");
    await expect(page.getByTestId("link-endpoint-a")).toHaveText("router-1:LAN1");
    await expect(page.getByTestId("link-endpoint-b")).toHaveText("switch-1:1");

    // Esc keeps the defaults: the review ends, the cable is untouched
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("new-cable-callout")).toHaveCount(0);
    await expect(page.getByTestId("inspector-document")).toBeVisible();
    expect((await getDoc(page)).links[0]?.cable).toEqual({ medium: "copper", category: "cat6" });
  });

  test("Keep dismisses the callout but keeps the cable selected", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    await connect(page, rt, "LAN1", sw, "1");
    await page.getByTestId("new-cable-dismiss").click();
    await expect(page.getByTestId("new-cable-callout")).toHaveCount(0);
    await expect(page.getByTestId("inspector-link")).toBeVisible();
  });

  test("editing category, length, color and label updates cable, label and color", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    const link = await connect(page, rt, "LAN1", sw, "1");

    await choose(page, "link-category", "cat6a");
    await expect.poll(async () => (await getDoc(page)).links[0]?.cable?.category).toBe("cat6a");

    const length = page.getByTestId("link-lengthM");
    await length.fill("abc");
    await length.press("Enter");
    await expect(page.getByTestId("link-lengthM-error")).toBeVisible();
    expect((await getDoc(page)).links[0]?.cable?.lengthM).toBeUndefined();
    await length.fill("2.5");
    await length.press("Enter");
    await expect.poll(async () => (await getDoc(page)).links[0]?.cable?.lengthM).toBe(2.5);
    await expect(page.getByTestId("link-lengthM-error")).toHaveCount(0);

    const color = page.getByTestId("link-color");
    await color.fill("blue");
    await color.press("Enter");
    await expect(page.getByTestId("link-color-error")).toBeVisible();
    await color.fill("#3b82f6");
    await color.press("Enter");
    await expect.poll(async () => (await getDoc(page)).links[0]?.cable?.color).toBe("#3b82f6");
    await expect(
      page.getByTestId(`cable-edge-${link.id}`).locator("path.react-flow__edge-path"),
    ).toHaveCSS("stroke", "rgb(59, 130, 246)");

    await page.getByTestId("link-cableLabel").fill("to-core");
    await page.getByTestId("link-cableLabel").blur();
    await expect.poll(async () => (await getDoc(page)).links[0]?.cable?.label).toBe("to-core");

    await page.getByTestId("link-negotiatedSpeedMbps").fill("1000");
    await page.getByTestId("link-negotiatedSpeedMbps").press("Enter");
    await expect.poll(async () => (await getDoc(page)).links[0]?.negotiatedSpeedMbps).toBe(1000);
    await page.getByTestId("link-notes").fill("patched in rack");
    await page.getByTestId("link-notes").blur();
    await expect.poll(async () => (await getDoc(page)).links[0]?.notes).toBe("patched in rack");

    // the selected cable shows its label on the canvas
    await expect(page.getByTestId(`cable-label-${link.id}`)).toContainText("cat6a · 2.5 m");
  });

  test("changing the medium to none drops the cable; a new medium needs a fitting grade", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    await connect(page, rt, "LAN1", sw, "1");
    await choose(page, "link-medium", "fiber-sm");
    await expect
      .poll(async () => (await getDoc(page)).links[0]?.cable)
      .toEqual({ medium: "fiber-sm" }); // cat6 does not fit fiber
    await page.getByTestId("link-category").click();
    await expect(page.getByRole("option", { name: "os2", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "cat6", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await choose(page, "link-medium", "No cable specified");
    await expect.poll(async () => (await getDoc(page)).links[0]).not.toHaveProperty("cable");
    await expect(page.getByTestId("link-category")).toBeDisabled();
  });

  test("swap exchanges the endpoints, endpoints select devices, delete removes the cable", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    const link = await connect(page, rt, "LAN1", sw, "1");
    await page.getByTestId("link-swap").click();
    await expect.poll(async () => (await getDoc(page)).links[0]?.a).toEqual(link.b);
    expect((await getDoc(page)).links[0]?.b).toEqual(link.a);
    await expect(page.getByTestId("link-endpoint-a")).toHaveText("switch-1:1");

    await page.getByTestId("link-endpoint-b").click();
    await expect.poll(() => selectedDevices(page)).toEqual([rt.id]);
    await expect(page.getByTestId("inspector-device")).toBeVisible();

    // select the cable again by clicking it on the canvas (at a point where it is the top element)
    await page.keyboard.press("Escape");
    const clickable = await page
      .getByTestId(`cable-edge-${link.id}`)
      .locator(".react-flow__edge-interaction")
      .evaluate((path: SVGPathElement) => {
        const m = path.getScreenCTM();
        if (!m) throw new Error("no CTM");
        const len = path.getTotalLength();
        const hits: { x: number; y: number; d: number }[] = [];
        for (let t = 0; t <= len; t += 3) {
          const p = path.getPointAtLength(t);
          const x = m.a * p.x + m.c * p.y + m.e;
          const y = m.b * p.x + m.d * p.y + m.f;
          if (document.elementFromPoint(x, y) === path)
            hits.push({ x, y, d: Math.abs(t - len / 2) });
        }
        hits.sort((a, b) => a.d - b.d);
        if (hits[0]) return { x: hits[0].x, y: hits[0].y };
        return null;
      });
    if (!clickable) throw new Error("no clickable point on the cable");
    await page.mouse.click(clickable.x, clickable.y);
    await expect.poll(async () => (await getState(page)).selection.linkIds).toEqual([link.id]);
    await page.getByTestId("link-delete").click();
    await expect.poll(async () => (await getDoc(page)).links.length).toBe(0);
    await expect(page.getByTestId("inspector-document")).toBeVisible();
    // the devices stay
    expect((await getDoc(page)).devices).toHaveLength(2);
  });
});

test.describe("inspector: multi-selection", () => {
  test("summary and Delete N items", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    await connect(page, rt, "LAN1", sw, "1");
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+a");
    await expect(page.getByTestId("inspector-multi")).toBeVisible();
    await expect(page.getByTestId("multi-summary")).toHaveText("2 devices and 1 cable");
    await page.getByRole("button", { name: "Delete 3 items" }).click();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(0);
    expect((await getDoc(page)).links).toHaveLength(0);
    await expect(page.getByTestId("inspector-document")).toBeVisible();
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    expect((await getDoc(page)).links).toHaveLength(1);
  });
});
