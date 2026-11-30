import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  addDevice,
  connect,
  type Doc,
  getDoc,
  getState,
  newDocument,
  ROUTER,
  SWITCH,
} from "./helpers";

// Force the download / <input type=file> fallback in every browser (browser-fs-access decides at
// import time with `"showOpenFilePicker" in self`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    for (const target of [window, Window.prototype]) {
      // biome-ignore lint/suspicious/noExplicitAny: removing optional platform APIs
      delete (target as any).showOpenFilePicker;
      // biome-ignore lint/suspicious/noExplicitAny: removing optional platform APIs
      delete (target as any).showSaveFilePicker;
    }
    // browser-fs-access prefers input.showPicker() when present; Playwright's WebKit does not
    // surface that as a `filechooser` event (a plain input.click() is), so use the click path.
    // biome-ignore lint/suspicious/noExplicitAny: removing optional platform APIs
    delete (HTMLInputElement.prototype as any).showPicker;
    // Playwright's Firefox reports an intercepted chooser as `cancel` before setFiles() runs, which
    // makes the library drop its input. Ignore cancel listeners on file inputs (real cancel is not
    // exercised here).
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      type: string,
      ...rest: [never, never]
    ) {
      if (type === "cancel" && this instanceof HTMLInputElement) return;
      return add.call(this, type, ...rest);
    } as typeof add;
  });
});

async function saveViaDownload(page: Page, how: "button" | "shortcut" = "button") {
  const download = page.waitForEvent("download");
  if (how === "button") await page.getByTestId("toolbar-save").click();
  else await page.keyboard.press("ControlOrMeta+s");
  const d = await download;
  const path = await d.path();
  return { name: d.suggestedFilename(), path, json: JSON.parse(readFileSync(path, "utf8")) as Doc };
}

async function openViaChooser(
  page: Page,
  trigger: string,
  file: string | { name: string; mimeType: string; buffer: Buffer },
) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId(trigger).click();
  await (await chooser).setFiles(file);
}

/** The canvas re-fits the view on load; the viewport is not document content. */
const withoutViewport = (doc: Doc): Doc => ({
  ...doc,
  views: doc.views.map(({ viewport: _viewport, ...view }) => view) as Doc["views"],
});

const textFile = (name: string, text: string) => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(text),
});

test.describe("persistence", () => {
  test("save, reload (autosave restore), recent list, open the saved file", async ({ page }) => {
    await newDocument(page);
    const a = await addDevice(page, SWITCH);
    const b = await addDevice(page, ROUTER);
    await connect(page, b, "LAN1", a, "1");
    await page.getByTestId("doc-name").fill("Persistence lab");
    await page.getByTestId("doc-name").blur();

    const saved = await saveViaDownload(page);
    expect(saved.name).toBe("persistence-lab.netstack.json");
    expect(saved.json.devices).toHaveLength(2);
    expect(saved.json.links).toHaveLength(1);
    await expect(page.getByText("Saved persistence-lab.netstack.json")).toBeVisible();
    const id = saved.json.document.id;

    // Reload: restored from the autosaved working copy.
    await page.reload();
    await expect(page.getByTestId(`device-node-${a.id}`)).toBeVisible();
    await expect(page.getByTestId(`device-node-${b.id}`)).toBeVisible();
    expect((await getState(page)).edgeCount).toBe(1);
    expect((await getState(page)).dirty).toBe(false);
    expect((await getState(page)).fileName).toBe("persistence-lab.netstack.json");

    // Home lists it.
    await page.getByRole("link", { name: "Home", exact: true }).click();
    const row = page.getByTestId(`recent-${id}`);
    await expect(row).toBeVisible();
    await expect(row).toContainText("Persistence lab");
    await expect(row).toContainText("persistence-lab.netstack.json");

    // Open the saved file from disk.
    await openViaChooser(page, "open-file", saved.path);
    await expect(page).toHaveURL(new RegExp(`/edit/${id}$`));
    await expect(page.getByTestId(`device-node-${a.id}`)).toBeVisible();
    expect(withoutViewport(await getDoc(page))).toEqual(withoutViewport(saved.json));
    expect((await getState(page)).dirty).toBe(false);
  });

  test("dirty indicator follows edits and saves", async ({ page }) => {
    await newDocument(page);
    await expect(page.getByTestId("dirty-indicator")).toHaveCount(0);
    await addDevice(page, SWITCH);
    await expect(page.getByTestId("dirty-indicator")).toBeVisible();
    await expect(page).toHaveTitle(/^• Untitled — Netstack$/);
    expect((await getState(page)).dirty).toBe(true);
    await saveViaDownload(page, "shortcut");
    await expect(page.getByTestId("dirty-indicator")).toHaveCount(0);
    await expect(page).toHaveTitle(/^Untitled — Netstack$/);
    // Panning the canvas is not an edit.
    await page.getByTestId("toolbar-fit").click();
    await expect(page.getByTestId("dirty-indicator")).toHaveCount(0);
  });

  test("an invalid file shows the errors and keeps the current document", async ({ page }) => {
    await newDocument(page);
    await addDevice(page, SWITCH);
    const before = await getDoc(page);
    const bad = JSON.stringify({ ...before, formatVersion: 1, devices: undefined });
    await openViaChooser(page, "toolbar-open", textFile("broken.netstack.json", bad));
    const dialog = page.getByTestId("open-error-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Could not open broken.netstack.json");
    await expect(page.getByTestId("open-error-list").locator("li").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(await getDoc(page)).toEqual(before);
  });

  test("a file that is not JSON shows the parse error", async ({ page }) => {
    await newDocument(page);
    const before = await getDoc(page);
    await openViaChooser(page, "toolbar-open", textFile("notes.json", "this is { not json"));
    await expect(page.getByTestId("open-error-dialog")).toBeVisible();
    await expect(page.getByTestId("open-error-parse")).not.toBeEmpty();
    await page.keyboard.press("Escape");
    expect(await getDoc(page)).toEqual(before);
  });

  test("Ctrl/Cmd+O opens the file picker", async ({ page }) => {
    await newDocument(page);
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("ControlOrMeta+o");
    await chooser;
  });

  test("examples are not added to the recent list, even when saved", async ({ page }) => {
    await page.goto("/edit/example-home");
    await expect(page.getByTestId("canvas")).toBeVisible();
    const pristine = (await getDoc(page)).devices.length;
    await addDevice(page, SWITCH);
    await page.waitForTimeout(1500);
    const saved = await saveViaDownload(page);
    expect(saved.json.devices).toHaveLength(pristine + 1);
    await page.reload();
    await expect(page.getByTestId("canvas")).toBeVisible();
    expect((await getDoc(page)).devices).toHaveLength(pristine);
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page.getByTestId("new-document")).toBeVisible();
    await expect(page.getByTestId("recent-list")).toHaveCount(0);
  });

  test("a new untouched document is not listed; removing a recent entry asks first", async ({
    page,
  }) => {
    await newDocument(page);
    await page.waitForTimeout(1200);
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page.getByTestId("new-document")).toBeVisible();
    await expect(page.getByTestId("recent-list")).toHaveCount(0);

    await page.getByTestId("new-document").click();
    await expect(page.getByTestId("canvas")).toBeVisible();
    await addDevice(page, SWITCH);
    const id = (await getDoc(page)).document.id;
    await expect.poll(async () => (await getState(page)).autosave).toBe("saved");
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page.getByTestId(`recent-${id}`)).toBeVisible();
    await expect(page.getByTestId(`recent-unsaved-${id}`)).toBeVisible();

    await page.getByTestId(`recent-remove-${id}`).click();
    await page.getByTestId("confirm-cancel").click();
    await expect(page.getByTestId(`recent-${id}`)).toBeVisible();
    await page.getByTestId(`recent-remove-${id}`).click();
    await page.getByTestId("confirm-ok").click();
    await expect(page.getByTestId("recent-list")).toHaveCount(0);
  });
});
