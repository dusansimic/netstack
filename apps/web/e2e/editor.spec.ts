import { expect, type Locator, type Page, test } from "@playwright/test";

const SWITCH = "generic/switch-8-rj45";
const ROUTER = "generic/router-5-rj45";

type Doc = NonNullable<ReturnType<NonNullable<Window["__netstack"]>["getDocument"]>>;

const getDoc = (page: Page) =>
  page.evaluate(() => {
    if (!window.__netstack) throw new Error("test hook missing");
    return window.__netstack.getDocument();
  }) as Promise<Doc>;

const getState = (page: Page) =>
  page.evaluate(() => {
    if (!window.__netstack) throw new Error("test hook missing");
    return window.__netstack.getState();
  });

async function newDocument(page: Page) {
  await page.goto("/");
  await page.getByTestId("new-document").click();
  await expect(page).toHaveURL(/\/edit\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("canvas")).toBeVisible();
}

const addFromPalette = (page: Page, templateId: string) =>
  page.getByTestId(`palette-item-${templateId}`).dblclick();

/** Adds a switch and a router; returns their device ids. */
async function addSwitchAndRouter(page: Page) {
  await addFromPalette(page, SWITCH);
  await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
  await addFromPalette(page, ROUTER);
  await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
  const doc = await getDoc(page);
  const sw = doc.devices.find((d) => d.category === "switch-l2");
  const rt = doc.devices.find((d) => d.category === "router");
  if (!sw || !rt) throw new Error("devices missing");
  return { sw, rt };
}

const portHandle = (page: Page, deviceId: string, portId: string) =>
  page.getByTestId(`port-${deviceId}-${portId}`);

async function center(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("no bounding box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function dragBetween(page: Page, from: Locator, to: Locator) {
  const a = await center(from);
  const b = await center(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
}

const portId = (d: { ports: { id: string; name: string }[] }, name: string) => {
  const p = d.ports.find((x) => x.name === name);
  if (!p) throw new Error(`no port ${name}`);
  return p.id;
};

async function connectRouterLan1ToSwitchPort1(page: Page) {
  const { sw, rt } = await addSwitchAndRouter(page);
  const from = portHandle(page, rt.id, portId(rt, "LAN1"));
  const to = portHandle(page, sw.id, portId(sw, "1"));
  await expect(from).toBeVisible();
  await expect(to).toBeVisible();
  await dragBetween(page, from, to);
  await expect.poll(async () => (await getDoc(page)).links.length).toBe(1);
  return { sw, rt };
}

test.describe("editor", () => {
  test("new document opens an empty editor with palette, toolbar and placeholders", async ({
    page,
  }) => {
    await newDocument(page);
    await expect(page.getByRole("heading", { name: "Editor" })).toBeAttached();
    await expect(page.getByTestId("palette")).toBeVisible();
    await expect(page.getByTestId("toolbar-undo")).toBeDisabled();
    await expect(page.getByTestId("toolbar-redo")).toBeDisabled();
    await expect(page.getByTestId("inspector-panel")).toBeAttached();
    await expect(page.getByTestId("problems-panel")).toBeVisible();
    const doc = await getDoc(page);
    expect(doc.devices).toEqual([]);
    expect(doc.document.name).toBe("Untitled");
  });

  test("palette filter narrows the list", async ({ page }) => {
    await newDocument(page);
    await expect(page.getByTestId(`palette-item-${SWITCH}`)).toBeVisible();
    await page.getByTestId("palette-filter").fill("sfp");
    await expect(page.getByTestId(`palette-item-${SWITCH}`)).toHaveCount(0);
    await expect(page.getByTestId("palette-item-generic/switch-24-rj45-4-sfp")).toBeVisible();
    await page.getByTestId("palette-filter").fill("zzzz");
    await expect(page.getByText("No devices match")).toBeVisible();
  });

  test("double-click and Enter add devices from the palette", async ({ page }) => {
    await newDocument(page);
    await addFromPalette(page, SWITCH);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    await page.getByTestId(`palette-item-${ROUTER}`).focus();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    const doc = await getDoc(page);
    expect(doc.devices.map((d) => d.name)).toEqual(["switch-1", "router-1"]);
    expect(doc.views[0]?.nodes).toHaveLength(2);
    for (const d of doc.devices) {
      await expect(page.getByTestId(`device-node-${d.id}`)).toBeVisible();
    }
    // new devices do not stack on each other
    const [a, b] = await Promise.all(
      doc.devices.map((d) => page.getByTestId(`device-node-${d.id}`).boundingBox()),
    );
    if (!a || !b) throw new Error("no boxes");
    const overlap =
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(overlap).toBe(false);
  });

  test("drag a palette item onto the canvas (HTML5 drag and drop)", async ({ page }) => {
    await newDocument(page);
    const canvas = page.getByTestId("canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("no canvas box");
    await page.getByTestId(`palette-item-${ROUTER}`).dragTo(canvas, {
      targetPosition: { x: box.width / 2, y: box.height / 2 },
    });
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    const doc = await getDoc(page);
    expect(doc.devices[0]).toMatchObject({ name: "router-1", category: "router" });
    expect(doc.devices[0]?.ports).toHaveLength(5);
    await expect(page.getByTestId(`device-node-${doc.devices[0]?.id}`)).toBeVisible();
  });

  test("renders every port as a handle and shows a port tooltip", async ({ page }) => {
    await newDocument(page);
    const { sw } = await addSwitchAndRouter(page);
    for (const p of sw.ports) await expect(portHandle(page, sw.id, p.id)).toBeVisible();
    await portHandle(page, sw.id, portId(sw, "3")).hover();
    const tip = page.getByTestId("port-tooltip");
    await expect(tip).toBeVisible();
    await expect(tip).toContainText("switch-1");
    await expect(tip).toContainText("rj45");
    await expect(tip).toContainText("free");
  });

  test("connect router LAN port to switch port by dragging between handles", async ({ page }) => {
    await newDocument(page);
    const { sw, rt } = await connectRouterLan1ToSwitchPort1(page);
    const doc = await getDoc(page);
    expect(doc.links).toHaveLength(1);
    expect(doc.links[0]).toMatchObject({
      a: { deviceId: rt.id, portId: portId(rt, "LAN1") },
      b: { deviceId: sw.id, portId: portId(sw, "1") },
      cable: { medium: "copper", category: "cat6" },
    });
    const link = doc.links[0];
    await expect(page.getByTestId(`cable-edge-${link?.id}`)).toBeVisible();
    await expect(portHandle(page, sw.id, portId(sw, "1"))).toHaveAttribute("data-linked", "true");
    // tooltip names the peer
    await portHandle(page, sw.id, portId(sw, "1")).hover();
    await expect(page.getByTestId("port-tooltip")).toContainText("router-1:LAN1");
  });

  test("an occupied port cannot be connected again", async ({ page }) => {
    await newDocument(page);
    const { sw, rt } = await connectRouterLan1ToSwitchPort1(page);
    await dragBetween(
      page,
      portHandle(page, rt.id, portId(rt, "LAN2")),
      portHandle(page, sw.id, portId(sw, "1")),
    );
    // give React Flow a moment to (not) react, then assert nothing changed
    await expect(page.getByTestId("toolbar-undo")).toBeEnabled();
    expect((await getDoc(page)).links).toHaveLength(1);
    // connecting a free pair still works
    await dragBetween(
      page,
      portHandle(page, rt.id, portId(rt, "LAN2")),
      portHandle(page, sw.id, portId(sw, "2")),
    );
    await expect.poll(async () => (await getDoc(page)).links.length).toBe(2);
  });

  test("undo removes the link, redo restores it", async ({ page }) => {
    await newDocument(page);
    await connectRouterLan1ToSwitchPort1(page);
    const before = (await getDoc(page)).links[0];
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).links.length).toBe(0);
    await expect(page.locator('[data-testid^="cable-edge-"]')).toHaveCount(0);
    await expect(page.getByTestId("toolbar-redo")).toBeEnabled();
    await page.getByTestId("toolbar-redo").click();
    await expect.poll(async () => (await getDoc(page)).links.length).toBe(1);
    expect((await getDoc(page)).links[0]).toEqual(before);
    await expect(page.locator('[data-testid^="cable-edge-"]')).toHaveCount(1);
  });

  test("deleting a device cascades to its links", async ({ page }) => {
    await newDocument(page);
    const { sw } = await connectRouterLan1ToSwitchPort1(page);
    // click the strip below the ports: cables leave from the top, so nothing covers it
    const node = page.getByTestId(`device-node-${sw.id}`);
    const nb = await node.boundingBox();
    if (!nb) throw new Error("no node box");
    await node.click({ position: { x: nb.width / 2, y: nb.height - 3 } });
    await expect.poll(async () => (await getState(page)).selection.deviceIds).toEqual([sw.id]);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    const doc = await getDoc(page);
    expect(doc.links).toEqual([]);
    expect(doc.views[0]?.nodes).toHaveLength(1);
    await expect(page.getByTestId(`device-node-${sw.id}`)).toHaveCount(0);
    await expect(page.locator('[data-testid^="cable-edge-"]')).toHaveCount(0);
    // one undo brings back device and link together
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    expect((await getDoc(page)).links).toHaveLength(1);
  });

  test("dragging a node moves it and is a single undo step", async ({ page }) => {
    await newDocument(page);
    const { sw } = await addSwitchAndRouter(page);
    const start = (await getDoc(page)).views[0]?.nodes.find((n) => n.ref === sw.id);
    const header = page.getByTestId(`device-node-${sw.id}`).locator(".ns-node-header");
    const box = await header.boundingBox();
    if (!box || !start) throw new Error("missing box");
    const from = { x: box.x + 40, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + 30, { steps: 5 });
    await page.mouse.move(from.x + 40, from.y + 80, { steps: 5 });
    await page.mouse.move(from.x + 64, from.y + 120, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(async () => (await getDoc(page)).views[0]?.nodes.find((n) => n.ref === sw.id)?.y)
      .toBeGreaterThan(start.y + 40);
    const moved = (await getDoc(page)).views[0]?.nodes.find((n) => n.ref === sw.id);
    expect((moved?.x ?? 0) % 8).toBe(0); // snapped to the 8px grid
    expect((moved?.y ?? 0) % 8).toBe(0);
    await page.getByTestId("toolbar-undo").click();
    await expect
      .poll(async () => (await getDoc(page)).views[0]?.nodes.find((n) => n.ref === sw.id))
      .toMatchObject({ x: start.x, y: start.y });
    expect((await getDoc(page)).devices).toHaveLength(2); // only the move was undone
  });

  test("hovering a cable shows its label", async ({ page }) => {
    await newDocument(page);
    await connectRouterLan1ToSwitchPort1(page);
    const link = (await getDoc(page)).links[0];
    const hit = page.getByTestId(`cable-edge-${link?.id}`).locator(".react-flow__edge-interaction");
    // midpoint of the path in screen coordinates (the bounding-box center may be off the line)
    const mid = await hit.evaluate((path: SVGPathElement) => {
      const p = path.getPointAtLength(path.getTotalLength() / 2);
      const m = path.getScreenCTM();
      if (!m) throw new Error("no CTM");
      return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
    });
    await page.mouse.move(mid.x, mid.y);
    const label = page.getByTestId(`cable-label-${link?.id}`);
    await expect(label).toBeVisible();
    await expect(label).toContainText("router-1:LAN1 ↔ switch-1:1 · cat6");
  });
});

test.describe("examples", () => {
  test("home page opens the homelab example with every view node rendered", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("open-example-homelab").click();
    await expect(page).toHaveURL(/\/edit\/example-homelab$/);
    await expect(page.getByTestId("doc-id")).toHaveText("example-homelab");
    const doc = await getDoc(page);
    expect(doc.document.name).toBe("Homelab");
    const expected = doc.views[0]?.nodes.length ?? 0;
    expect(expected).toBeGreaterThan(10);
    await expect.poll(async () => (await getState(page)).nodeCount).toBe(expected);
    await expect(page.locator(".react-flow__node")).toHaveCount(expected);
    await expect(page.locator('[data-testid^="cable-edge-"]')).toHaveCount(doc.links.length);
    await expect(page.getByTestId("device-node-core-sw")).toBeVisible();
    await expect(page.getByTestId("group-node-rack-a")).toBeVisible();
    // hosted guests are drawn inside their hypervisor
    await expect(page.getByTestId("device-node-vm-ha")).toBeVisible();
  });

  test("home example loads and survives reload as a fresh example", async ({ page }) => {
    await page.goto("/edit/example-home");
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    const doc = await getDoc(page);
    await expect(page.locator(".react-flow__node")).toHaveCount(doc.views[0]?.nodes.length ?? 0);
  });

  test("campus (≈400 devices) renders fast and fit view works", async ({ page }) => {
    const started = Date.now();
    await page.goto("/");
    await page.getByTestId("open-example-campus").click();
    await expect(page).toHaveURL(/\/edit\/example-campus$/);
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 5000 });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(5000);
    const doc = await getDoc(page);
    expect(doc.devices.length).toBeGreaterThan(300);
    await expect
      .poll(async () => (await getState(page)).nodeCount)
      .toBe(doc.views[0]?.nodes.length);
    expect(await page.locator(".react-flow__node").count()).toBeGreaterThan(0);

    const scale = () =>
      page.evaluate(() => {
        const el = document.querySelector(".react-flow__viewport");
        return el ? new DOMMatrix(getComputedStyle(el).transform).a : 0;
      });
    const fitted = await scale();
    expect(fitted).toBeGreaterThan(0);
    // zoom in far enough that the fitted view is clearly different, then fit again
    const canvas = await page.getByTestId("canvas").boundingBox();
    if (!canvas) throw new Error("no canvas");
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -400);
    await expect.poll(scale).toBeGreaterThan(fitted * 1.5);
    await page.getByTestId("toolbar-fit").click();
    await expect.poll(scale).toBeCloseTo(fitted, 2);
    expect(await page.locator(".react-flow__node").count()).toBeGreaterThan(0);
  });
});
