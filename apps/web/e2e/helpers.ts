import { expect, type Locator, type Page } from "@playwright/test";

export const SWITCH = "generic/switch";
export const ROUTER = "generic/router";
/** Port counts of the old 24x RJ45 + 4x SFP preset (keeps port names "1".."24" + SFP ports). */
export const SW_24_4 = { rj45: 24, sfp: 4 };

/** Catalog ids whose placement first asks for port counts (dialog). */
const PROMPTED = new Set([
  "generic/switch",
  "generic/switch-poe",
  "generic/switch-l3",
  "generic/router",
  "generic/gateway",
  "generic/gateway-wifi",
  "generic/gateway-rack",
  "generic/firewall",
  "generic/patch-panel",
]);
export const needsPlaceDialog = (catalogId: string) => PROMPTED.has(catalogId);

export type Doc = NonNullable<ReturnType<NonNullable<Window["__netstack"]>["getDocument"]>>;
export type Dev = Doc["devices"][number];

export const getDoc = (page: Page) =>
  page.evaluate(() => {
    if (!window.__netstack) throw new Error("test hook missing");
    return window.__netstack.getDocument();
  }) as Promise<Doc>;

export const getState = (page: Page) =>
  page.evaluate(() => {
    if (!window.__netstack) throw new Error("test hook missing");
    return window.__netstack.getState();
  });

export async function newDocument(page: Page) {
  await page.goto("/");
  await page.getByTestId("new-document").click();
  await expect(page).toHaveURL(/\/edit\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("canvas")).toBeVisible();
}

export const addFromPalette = (page: Page, templateId: string) =>
  page.getByTestId(`palette-item-${templateId}`).dblclick();

/** Fills the placement dialog (counts by port set id; unset sets keep their default) and confirms. */
export async function confirmPlaceDialog(page: Page, counts: Record<string, number> = {}) {
  await expect(page.getByTestId("place-dialog")).toBeVisible();
  for (const [setId, n] of Object.entries(counts)) {
    const input = page.getByTestId(`place-count-${setId}`);
    await input.fill(String(n));
    await input.press("Tab"); // blur commits the value
    await expect(input).toHaveValue(String(n));
  }
  await page.getByTestId("place-confirm").click();
  await expect(page.getByTestId("place-dialog")).toBeHidden();
}

/**
 * Adds a device from the palette (double-click), answering the port count dialog when the
 * template has one, and returns it (the newest device of the document).
 */
export async function placeWithCounts(
  page: Page,
  catalogId: string,
  counts?: Record<string, number>,
): Promise<Dev> {
  const before = (await getDoc(page)).devices.length;
  await addFromPalette(page, catalogId);
  if (needsPlaceDialog(catalogId)) await confirmPlaceDialog(page, counts);
  await expect.poll(async () => (await getDoc(page)).devices.length).toBe(before + 1);
  const device = (await getDoc(page)).devices.at(-1);
  if (!device) throw new Error("device missing");
  await expect(page.getByTestId(`device-node-${device.id}`)).toBeVisible();
  return device;
}

/** Adds a device from the palette with default counts. */
export const addDevice = (page: Page, templateId: string): Promise<Dev> =>
  placeWithCounts(page, templateId);

export const portHandle = (page: Page, deviceId: string, portId: string) =>
  page.getByTestId(`port-${deviceId}-${portId}`);

export const portId = (d: { ports: { id: string; name: string }[] }, name: string) => {
  const p = d.ports.find((x) => x.name === name);
  if (!p) throw new Error(`no port ${name}`);
  return p.id;
};

async function center(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("no bounding box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function dragBetween(page: Page, from: Locator, to: Locator) {
  const a = await center(from);
  const b = await center(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
}

/** Connects `a`:portA to `b`:portB by dragging; waits for the new link and returns its id. */
export async function connect(page: Page, a: Dev, portA: string, b: Dev, portB: string) {
  const before = (await getDoc(page)).links.length;
  const from = portHandle(page, a.id, portId(a, portA));
  const to = portHandle(page, b.id, portId(b, portB));
  await expect(from).toBeVisible();
  await expect(to).toBeVisible();
  await dragBetween(page, from, to);
  await expect.poll(async () => (await getDoc(page)).links.length).toBe(before + 1);
  const link = (await getDoc(page)).links.at(-1);
  if (!link) throw new Error("link missing");
  return link;
}

/** Clicks the strip below the ports of a node (cables leave at the top; nothing covers it). */
export async function clickNodeBody(
  page: Page,
  deviceId: string,
  modifiers: ("Shift" | "ControlOrMeta")[] = [],
) {
  const node = page.getByTestId(`device-node-${deviceId}`);
  const box = await node.boundingBox();
  if (!box) throw new Error("no node box");
  await node.click({ position: { x: box.width / 2, y: box.height - 3 }, modifiers });
}

export const selectedDevices = async (page: Page) => (await getState(page)).selection.deviceIds;

/** Center of a locator relative to the canvas center, in px. */
export async function offsetFromCanvasCenter(page: Page, locator: Locator) {
  const canvas = await page.getByTestId("canvas").boundingBox();
  const box = await locator.boundingBox();
  if (!canvas || !box) throw new Error("no boxes");
  return {
    dx: box.x + box.width / 2 - (canvas.x + canvas.width / 2),
    dy: box.y + box.height / 2 - (canvas.y + canvas.height / 2),
  };
}

/** Center of the union of several locators relative to the canvas center, in px. */
export async function groupOffsetFromCanvasCenter(page: Page, locators: Locator[]) {
  const canvas = await page.getByTestId("canvas").boundingBox();
  const boxes = await Promise.all(locators.map((l) => l.boundingBox()));
  if (!canvas || boxes.some((b) => !b)) throw new Error("no boxes");
  const rects = boxes as NonNullable<(typeof boxes)[number]>[];
  const left = Math.min(...rects.map((b) => b.x));
  const top = Math.min(...rects.map((b) => b.y));
  const right = Math.max(...rects.map((b) => b.x + b.width));
  const bottom = Math.max(...rects.map((b) => b.y + b.height));
  return {
    dx: (left + right) / 2 - (canvas.x + canvas.width / 2),
    dy: (top + bottom) / 2 - (canvas.y + canvas.height / 2),
  };
}

export type Grp = Doc["groups"][number];
type Pt = { x: number; y: number };

/** Adds a group from the palette (double-click) and returns it (the newest group). */
export async function addGroup(page: Page, kind: string): Promise<Grp> {
  const before = (await getDoc(page)).groups.length;
  await page.getByTestId(`palette-group-item-${kind}`).dblclick();
  await expect.poll(async () => (await getDoc(page)).groups.length).toBe(before + 1);
  const group = (await getDoc(page)).groups.at(-1);
  if (!group) throw new Error("group missing");
  await expect(page.getByTestId(`group-node-${group.id}`)).toBeVisible();
  return group;
}

export const nodeOf = async (page: Page, ref: string) =>
  (await getDoc(page)).views[0]?.nodes.find((n) => n.ref === ref);
export const deviceById = async (page: Page, id: string) =>
  (await getDoc(page)).devices.find((d) => d.id === id);
export const groupById = async (page: Page, id: string) =>
  (await getDoc(page)).groups.find((g) => g.id === id);

export const box = async (locator: Locator) => {
  const b = await locator.boundingBox();
  if (!b) throw new Error("no bounding box");
  return b;
};

/** Where a node is grabbed for dragging: inside its header / label, away from ports. */
export const GRAB: Pt = { x: 14, y: 14 };

/** Drags `node` (grabbed at `grab` relative to its top-left) by (dx, dy) screen pixels. */
export async function dragNodeBy(
  page: Page,
  node: Locator,
  dx: number,
  dy: number,
  grab: Pt = GRAB,
) {
  const b = await box(node);
  const sx = b.x + grab.x;
  const sy = b.y + grab.y;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + dx / 2, sy + dy / 2, { steps: 6 });
  await page.mouse.move(sx + dx, sy + dy, { steps: 10 });
  await page.mouse.up();
}

/** Drags `node` so that its center lands on the center of `target`. */
export async function dragNodeOnto(page: Page, node: Locator, target: Locator, grab: Pt = GRAB) {
  const a = await box(node);
  const b = await box(target);
  await dragNodeBy(
    page,
    node,
    b.x + b.width / 2 - (a.x + a.width / 2),
    b.y + b.height / 2 - (a.y + a.height / 2),
    grab,
  );
}
