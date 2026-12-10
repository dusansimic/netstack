import { expect, test } from "@playwright/test";
import {
  addDevice,
  addFromPalette,
  clickNodeBody,
  confirmPlaceDialog,
  connect,
  getDoc,
  newDocument,
  placeWithCounts,
  ROUTER,
  SW_24_4,
  SWITCH,
  selectedDevices,
} from "./helpers";

const PC = "generic/pc";
const RACK_GATEWAY = "generic/gateway-rack";

test.describe("port counts", () => {
  test("adding a switch asks for counts; 24 + 4 gives 28 ports in the table", async ({ page }) => {
    await newDocument(page);
    const sw = await placeWithCounts(page, SWITCH, SW_24_4);
    expect(sw.ports).toHaveLength(28);
    await expect(page.getByTestId("ports-table").locator("tbody tr")).toHaveCount(28);
    for (const p of sw.ports) await expect(page.getByTestId(`port-row-${p.id}`)).toBeVisible();
  });

  test("dropping a switch on the canvas opens the same dialog", async ({ page }) => {
    await newDocument(page);
    const canvas = page.getByTestId("canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("no canvas box");
    await page.getByTestId(`palette-item-${SWITCH}`).dragTo(canvas, {
      targetPosition: { x: box.width / 2, y: box.height / 2 },
    });
    await expect(page.getByTestId("place-total")).toContainText("8 ports");
    await confirmPlaceDialog(page, SW_24_4);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    expect((await getDoc(page)).devices[0]?.ports).toHaveLength(28);
  });

  test("Esc in the dialog adds no device", async ({ page }) => {
    await newDocument(page);
    await addFromPalette(page, SWITCH);
    await expect(page.getByTestId("place-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("place-dialog")).toBeHidden();
    expect((await getDoc(page)).devices).toHaveLength(0);
  });

  test("Cancel adds no device either", async ({ page }) => {
    await newDocument(page);
    await addFromPalette(page, SWITCH);
    await page.getByTestId("place-cancel").click();
    await expect(page.getByTestId("place-dialog")).toBeHidden();
    expect((await getDoc(page)).devices).toHaveLength(0);
  });

  test("the dialog pre-fills the last used counts", async ({ page }) => {
    await newDocument(page);
    await placeWithCounts(page, SWITCH, SW_24_4);
    await addFromPalette(page, SWITCH);
    await expect(page.getByTestId("place-count-rj45")).toHaveValue("24");
    await expect(page.getByTestId("place-count-sfp")).toHaveValue("4");
    await expect(page.getByTestId("place-total")).toContainText("28 ports");
    await page.getByTestId("place-inc-sfp").click();
    await expect(page.getByTestId("place-count-sfp")).toHaveValue("5");
    await page.getByTestId("place-confirm").click();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    expect((await getDoc(page)).devices[1]?.ports).toHaveLength(29);
  });

  test("a PC is placed without a dialog", async ({ page }) => {
    await newDocument(page);
    await addFromPalette(page, PC);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    await expect(page.getByTestId("place-dialog")).toHaveCount(0);
  });

  test("inspector + on RJ45 adds port 25; Ctrl+Z restores the previous count", async ({ page }) => {
    await newDocument(page);
    const sw = await placeWithCounts(page, SWITCH, SW_24_4);
    await expect(page.getByTestId("port-count-rj45")).toHaveValue("24");
    await page.getByTestId("port-count-inc-rj45").click();
    await expect(page.getByTestId("port-count-rj45")).toHaveValue("25");
    await expect
      .poll(async () => (await getDoc(page)).devices[0]?.ports.some((p) => p.name === "25"))
      .toBe(true);
    expect((await getDoc(page)).devices[0]?.ports).toHaveLength(29);
    await expect(page.getByTestId("ports-table").locator("tbody tr")).toHaveCount(29);

    // focus back on the canvas so the shortcut is not swallowed by the stepper
    await clickNodeBody(page, sw.id);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await getDoc(page)).devices[0]?.ports.length).toBe(28);
    await expect(page.getByTestId("port-count-rj45")).toHaveValue("24");
  });

  test("a cabled last port blocks − and the tooltip names the peer", async ({ page }) => {
    await newDocument(page);
    const sw = await placeWithCounts(page, SWITCH, SW_24_4);
    const rt = await addDevice(page, ROUTER);
    await connect(page, rt, "LAN1", sw, "24");
    await clickNodeBody(page, sw.id);
    await expect.poll(() => selectedDevices(page)).toEqual([sw.id]);

    await expect(page.getByTestId("port-count-dec-rj45")).toBeDisabled();
    const blocked = page.getByTestId("port-count-dec-rj45-blocked");
    await blocked.hover();
    await expect(page.getByTestId("port-count-dec-rj45-tooltip").first()).toContainText(
      "router-1:LAN1",
    );
    // the count did not change
    expect((await getDoc(page)).devices[0]?.ports).toHaveLength(28);
  });

  test("the blocked − is reachable by keyboard and shows the tooltip on focus", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await placeWithCounts(page, SWITCH, SW_24_4);
    const rt = await addDevice(page, ROUTER);
    await connect(page, rt, "LAN1", sw, "24");
    await clickNodeBody(page, sw.id);
    await expect.poll(() => selectedDevices(page)).toEqual([sw.id]);
    await page.getByTestId("port-count-dec-rj45-blocked").focus();
    await expect(page.getByTestId("port-count-dec-rj45-tooltip").first()).toContainText(
      "router-1:LAN1",
    );
  });

  test("a rack gateway dropped into a rack with 8 PoE ports mounts as 1U", async ({ page }) => {
    await page.goto("/edit/example-homelab");
    const rack = page.getByTestId("group-node-rack-a");
    await expect(rack).toBeVisible();
    const before = (await getDoc(page)).devices.length;
    const box = await rack.boundingBox();
    if (!box) throw new Error("no group box");
    await page.getByTestId(`palette-item-${RACK_GATEWAY}`).dragTo(rack, {
      targetPosition: { x: box.width - 40, y: 60 },
    });
    await expect(page.getByTestId("place-dialog")).toBeVisible();
    await expect(page.getByTestId("place-count-lan")).toHaveValue("8");
    await expect(page.getByTestId("place-count-poe")).toHaveValue("0");
    await expect(page.getByTestId("place-count-sfp")).toHaveValue("2");
    await confirmPlaceDialog(page, { poe: 8 });
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(before + 1);
    const gw = (await getDoc(page)).devices.at(-1);
    expect(gw?.rack).toMatchObject({ groupId: "rack-a", uHeight: 1 });
    expect(gw?.ports.filter((p) => p.name.startsWith("PoE"))).toHaveLength(8);
    expect(gw?.ports.filter((p) => p.poe?.role === "pse")).toHaveLength(8);
  });
});
