import { expect, type Page, test } from "@playwright/test";
import {
  addDevice,
  clickNodeBody,
  connect,
  getDoc,
  getState,
  newDocument,
  SWITCH,
} from "./helpers";

const allIds = async (page: Page) => {
  const d = await getDoc(page);
  return [
    ...d.devices.flatMap((x) => [x.id, ...x.ports.map((p) => `${x.id}/${p.id}`)]),
    ...d.links.map((l) => l.id),
  ];
};

/** Two switches joined by a cable, both selected (shift-click). */
async function twoConnectedSwitches(page: Page) {
  await newDocument(page);
  const a = await addDevice(page, SWITCH);
  const b = await addDevice(page, SWITCH);
  await connect(page, a, "1", b, "1");
  await clickNodeBody(page, a.id);
  await page.keyboard.press("ControlOrMeta+a");
  await expect
    .poll(async () => (await getState(page)).selection.deviceIds.sort())
    .toEqual([a.id, b.id].sort());
  return { a, b };
}

test.describe("copy and paste", () => {
  test("Ctrl+C / Ctrl+V pastes devices and the cable between them with fresh ids", async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    }
    const { a, b } = await twoConnectedSwitches(page);
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(4);
    const doc = await getDoc(page);
    expect(doc.links).toHaveLength(2);
    const ids = await allIds(page);
    expect(new Set(ids).size).toBe(ids.length);

    // The copies are the new selection and are wired to each other, not to the originals.
    const copies = doc.devices.filter((d) => d.id !== a.id && d.id !== b.id).map((d) => d.id);
    expect((await getState(page)).selection.deviceIds.sort()).toEqual(copies.sort());
    const copyLink = doc.links.find((l) => copies.includes(l.a.deviceId));
    expect(copies).toContain(copyLink?.b.deviceId);
    expect(doc.devices.map((d) => d.name).sort()).toEqual([
      "switch-1",
      "switch-1-copy",
      "switch-2",
      "switch-2-copy",
    ]);
    expect((await getState(page)).errorCodes).toEqual([]);

    // One undo removes the whole paste.
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    expect((await getDoc(page)).links).toHaveLength(1);
  });

  test("Ctrl+D duplicates the selection including the cable between devices", async ({ page }) => {
    await twoConnectedSwitches(page);
    await page.keyboard.press("ControlOrMeta+d");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(4);
    expect((await getDoc(page)).links).toHaveLength(2);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
  });

  test("Ctrl+X removes the selection, Ctrl+V brings it back", async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    }
    const { a, b } = await twoConnectedSwitches(page);
    const nodeOf = (d: Awaited<ReturnType<typeof getDoc>>, id: string) =>
      d.views[0].nodes.find((n) => n.ref === id);
    const before = await getDoc(page);
    const gap = {
      x: (nodeOf(before, b.id)?.x ?? 0) - (nodeOf(before, a.id)?.x ?? 0),
      y: (nodeOf(before, b.id)?.y ?? 0) - (nodeOf(before, a.id)?.y ?? 0),
    };
    await page.keyboard.press("ControlOrMeta+x");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(0);
    expect((await getDoc(page)).links).toHaveLength(0);
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    const doc = await getDoc(page);
    expect(doc.links).toHaveLength(1);
    expect(doc.devices.map((d) => d.name).sort()).toEqual(["switch-1", "switch-2"]);
    // The group keeps its layout (pasted at the pointer, which rests over the canvas).
    const [first, second] = doc.devices.map((d) => nodeOf(doc, d.id));
    expect({
      x: (second?.x ?? 0) - (first?.x ?? 0),
      y: (second?.y ?? 0) - (first?.y ?? 0),
    }).toEqual(gap);
    expect((await getState(page)).errorCodes).toEqual([]);
  });

  test("pastes into another new document", async ({ page, context, browserName }) => {
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    }
    await twoConnectedSwitches(page);
    await page.keyboard.press("ControlOrMeta+c");

    // Navigate inside the app (no reload) so the in-memory copy survives where the clipboard API is denied.
    await page.locator('header a[href="/"]').first().click();
    await page.getByTestId("new-document").click();
    await expect(page).toHaveURL(/\/edit\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("canvas")).toBeVisible();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(0);

    await page.getByTestId("canvas").hover({ position: { x: 300, y: 200 } });
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    const doc = await getDoc(page);
    expect(doc.links).toHaveLength(1);
    expect(doc.devices.map((d) => d.name).sort()).toEqual(["switch-1", "switch-2"]);
    expect((await getState(page)).errorCodes).toEqual([]);
  });
});
