import { expect, test } from "@playwright/test";
import {
  addDevice,
  clickNodeBody,
  connect,
  getDoc,
  getState,
  newDocument,
  offsetFromCanvasCenter,
  ROUTER,
  SWITCH,
  selectedDevices,
} from "./helpers";

test.describe("keyboard shortcuts", () => {
  test("Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo", async ({ page }) => {
    await newDocument(page);
    await addDevice(page, SWITCH);
    await addDevice(page, ROUTER);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(0);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    await page.keyboard.press("ControlOrMeta+y");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    expect((await getState(page)).canRedo).toBe(false);
  });

  test("Delete and Backspace remove the selection, cables cascade, one undo restores", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    await connect(page, rt, "LAN1", sw, "1");

    await clickNodeBody(page, sw.id);
    await expect.poll(() => selectedDevices(page)).toEqual([sw.id]);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    expect((await getDoc(page)).links).toHaveLength(0);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    expect((await getDoc(page)).links).toHaveLength(1);

    await clickNodeBody(page, rt.id);
    await expect.poll(() => selectedDevices(page)).toEqual([rt.id]);
    await page.keyboard.press("Backspace");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    // nothing selected: Delete does nothing
    await page.keyboard.press("Delete");
    expect((await getDoc(page)).devices).toHaveLength(1);
  });

  test("Delete removes a selected cable only", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    const link = await connect(page, rt, "LAN1", sw, "1"); // the new cable is selected
    await expect.poll(async () => (await getState(page)).selection.linkIds).toEqual([link.id]);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await getDoc(page)).links.length).toBe(0);
    expect((await getDoc(page)).devices).toHaveLength(2);
  });

  test("Ctrl/Cmd+D duplicates selected devices 40 px down-right, without cables", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    await connect(page, rt, "LAN1", sw, "1");
    await page.keyboard.press("Escape");
    await clickNodeBody(page, sw.id);
    await expect.poll(() => selectedDevices(page)).toEqual([sw.id]);
    const original = (await getDoc(page)).views[0]?.nodes.find((n) => n.ref === sw.id);

    await page.keyboard.press("ControlOrMeta+d");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(3);
    const doc = await getDoc(page);
    const copy = doc.devices.at(-1);
    expect(copy?.name).toBe("switch-1-copy");
    expect(copy?.id).not.toBe(sw.id);
    expect(doc.links).toHaveLength(1);
    const node = doc.views[0]?.nodes.find((n) => n.ref === copy?.id);
    expect(node).toMatchObject({ x: (original?.x ?? 0) + 40, y: (original?.y ?? 0) + 40 });
    // the copy is the new selection, so a second Ctrl+D copies the copy
    expect(await selectedDevices(page)).toEqual([copy?.id]);
    await page.keyboard.press("ControlOrMeta+d");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(4);
    expect((await getDoc(page)).devices.at(-1)?.name).toBe("switch-1-copy-copy");
    await expect(page.getByTestId(`device-node-${copy?.id}`)).toBeVisible();

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(3);
  });

  test("Ctrl/Cmd+A selects everything and Esc clears the selection", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    const link = await connect(page, rt, "LAN1", sw, "1");
    await page.keyboard.press("ControlOrMeta+a");
    await expect
      .poll(async () => (await getState(page)).selection)
      .toEqual({
        deviceIds: expect.arrayContaining([sw.id, rt.id]),
        linkIds: [link.id],
        logicalLinkIds: [],
        groupIds: [],
      });
    await expect(page.getByTestId(`device-node-${sw.id}`)).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("Escape");
    await expect
      .poll(async () => (await getState(page)).selection)
      .toEqual({ deviceIds: [], linkIds: [], logicalLinkIds: [], groupIds: [] });
    await expect(page.getByTestId(`device-node-${sw.id}`)).toHaveAttribute(
      "data-selected",
      "false",
    );
  });

  test("Ctrl/Cmd+F focuses the search; Enter selects the first hit and centers on it", async ({
    page,
  }) => {
    await newDocument(page);
    await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    await page.keyboard.press("Escape");
    // give the router a management IP to search by
    await page.getByTestId(`device-node-${rt.id}`).locator(".ns-node-header").click();
    await page.getByTestId("inspector-mgmtIpv4").fill("10.1.2.3");
    await page.getByTestId("inspector-mgmtIpv4").press("Enter");
    await expect.poll(async () => (await getDoc(page)).devices[1]?.mgmt?.ipv4).toBe("10.1.2.3");
    await page.keyboard.press("Escape"); // the field blurred on Enter: this clears the selection
    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } }); // empty pane

    await page.keyboard.press("ControlOrMeta+f");
    const input = page.getByTestId("search-input");
    await expect(input).toBeFocused();
    await input.pressSequentially("10.1.2");
    await expect(page.getByTestId("search-hit")).toHaveCount(1);
    await expect(page.getByTestId("search-hit")).toContainText("router-1");
    await expect(page.getByTestId("search-hit")).toContainText("ipv4 10.1.2.3");
    await input.press("Enter");
    await expect.poll(() => selectedDevices(page)).toEqual([rt.id]);
    await expect(input).toHaveValue("");
    await expect(input).not.toBeFocused();
    const { dx, dy } = await offsetFromCanvasCenter(page, page.getByTestId(`device-node-${rt.id}`));
    expect(Math.abs(dx)).toBeLessThan(40);
    expect(Math.abs(dy)).toBeLessThan(40);
  });

  test("search finds ports by name, arrow keys move the highlight, Esc closes", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    await page.keyboard.press("ControlOrMeta+f");
    const input = page.getByTestId("search-input");
    await input.pressSequentially("lan");
    // LAN1..LAN4 on the router
    await expect(page.getByTestId("search-hit")).toHaveCount(4);
    await expect(page.getByTestId("search-hit").first()).toContainText("router-1:LAN1");
    await input.press("ArrowDown");
    await input.press("ArrowDown");
    await expect(page.getByTestId("search-hit").nth(2)).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    await expect.poll(() => selectedDevices(page)).toEqual([rt.id]);

    await page.keyboard.press("ControlOrMeta+f");
    await input.pressSequentially("switch");
    await expect(page.getByTestId("search-hit")).toHaveCount(1);
    await input.press("Escape");
    await expect(page.getByTestId("search-results")).toHaveCount(0);
    await expect(input).toHaveValue("");
    // Esc inside the search box does not touch the selection
    expect(await selectedDevices(page)).toEqual([rt.id]);
    expect(sw.id).not.toBe(rt.id);
  });

  test("a query without matches says so and Enter does nothing", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+f");
    await page.getByTestId("search-input").pressSequentially("zzzz");
    await expect(page.getByTestId("search-results")).toContainText("No matches");
    await page.getByTestId("search-input").press("Enter");
    expect(await selectedDevices(page)).toEqual([]);
    expect(sw.id).toBeTruthy();
  });

  test("shortcuts are ignored while typing in a text field", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    await addDevice(page, ROUTER);
    await clickNodeBody(page, sw.id);
    await expect.poll(() => selectedDevices(page)).toEqual([sw.id]);

    const hostname = page.getByTestId("inspector-hostname");
    await hostname.click();
    await hostname.pressSequentially("abc");
    await page.keyboard.press("Backspace"); // edits the text, not the document
    await page.keyboard.press("Delete");
    await page.keyboard.press("ControlOrMeta+a"); // selects the text, not the devices
    await page.keyboard.press("ControlOrMeta+d");
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+y");
    await page.keyboard.press("?");
    await expect(page.getByTestId("shortcuts-dialog")).toHaveCount(0);
    expect((await getDoc(page)).devices).toHaveLength(2);
    expect(await selectedDevices(page)).toEqual([sw.id]);

    // same for the palette filter and the notes textarea
    await page.getByTestId("palette-filter").fill("sw");
    await page.getByTestId("palette-filter").press("ControlOrMeta+a");
    await page.getByTestId("palette-filter").press("Delete");
    expect((await getDoc(page)).devices).toHaveLength(2);
    const notes = page.getByTestId("inspector-notes");
    await notes.click();
    await notes.pressSequentially("x");
    await notes.press("Backspace");
    await notes.press("ControlOrMeta+d");
    expect((await getDoc(page)).devices).toHaveLength(2);

    // back on the canvas the same keys work again
    await clickNodeBody(page, sw.id);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
  });

  test("? and the toolbar button open the shortcuts dialog", async ({ page }) => {
    await newDocument(page);
    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("?");
    const dialog = page.getByTestId("shortcuts-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Keyboard shortcuts");
    await expect(dialog).toContainText("Duplicate selected devices");
    await expect(dialog).toContainText("Undo");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await page.getByTestId("toolbar-help").click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});
