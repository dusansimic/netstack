import { expect, type Page, test } from "@playwright/test";
import {
  addDevice,
  connect,
  dragBetween,
  getDoc,
  getState,
  newDocument,
  ROUTER,
  SWITCH,
} from "./helpers";

// Logical edges between devices at the same height are flat lines with an empty bounding box,
// which Playwright does not call visible: check that they are attached instead.
const logicalHandle = (page: Page, deviceId: string) =>
  page.getByTestId(`logical-handle-${deviceId}`);

const choose = async (page: Page, trigger: string, option: string) => {
  await page.getByTestId(trigger).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};

/** Switches to logical mode and drags from the logical handle of `a` to the one of `b`. */
async function connectLogical(page: Page, a: string, b: string) {
  await page.getByTestId("connection-mode-logical").click();
  await dragBetween(page, logicalHandle(page, a), logicalHandle(page, b));
  await expect(page.getByTestId("logical-dialog")).toBeVisible();
}

test.describe("logical links", () => {
  test("a VPN between two routers: dialog, edge, undo and redo", async ({ page }) => {
    await newDocument(page);
    const a = await addDevice(page, ROUTER);
    const b = await addDevice(page, ROUTER);
    await connectLogical(page, a.id, b.id);

    await choose(page, "logical-kind", "vpn");
    await page.getByTestId("logical-protocol").fill("wireguard");
    await page.getByTestId("logical-label").fill("WG tunnel");
    await page.getByTestId("logical-confirm").click();
    await expect(page.getByTestId("logical-dialog")).toBeHidden();

    await expect.poll(async () => (await getDoc(page)).logicalLinks.length).toBe(1);
    const link = (await getDoc(page)).logicalLinks[0];
    expect(link).toMatchObject({
      kind: "vpn",
      label: "WG tunnel",
      properties: { protocol: "wireguard" },
    });
    expect(link?.endpoints.map((e) => e.deviceId)).toEqual([a.id, b.id]);
    await expect(page.getByTestId(`logical-edge-${link?.id}`)).toBeAttached();
    expect((await getState(page)).selection.logicalLinkIds).toEqual([link?.id]);
    await expect(page.getByTestId("inspector-logical")).toBeVisible();

    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).logicalLinks.length).toBe(0);
    await expect(page.getByTestId(`logical-edge-${link?.id}`)).toHaveCount(0);
    await page.getByTestId("toolbar-redo").click();
    await expect.poll(async () => (await getDoc(page)).logicalLinks.length).toBe(1);
    await expect(page.getByTestId(`logical-edge-${link?.id}`)).toBeAttached();
  });

  test("cancelling the dialog creates nothing; L toggles the mode", async ({ page }) => {
    await newDocument(page);
    const a = await addDevice(page, ROUTER);
    const b = await addDevice(page, ROUTER);
    await page.keyboard.press("l");
    await expect.poll(async () => (await getState(page)).connectionMode).toBe("logical");
    await dragBetween(page, logicalHandle(page, a.id), logicalHandle(page, b.id));
    await expect(page.getByTestId("logical-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("logical-dialog")).toBeHidden();
    expect((await getDoc(page)).logicalLinks).toEqual([]);
    await dragBetween(page, logicalHandle(page, a.id), logicalHandle(page, b.id));
    await page.getByTestId("logical-cancel").click();
    await expect(page.getByTestId("logical-dialog")).toBeHidden();
    expect((await getDoc(page)).logicalLinks).toEqual([]);
    await page.keyboard.press("l");
    await expect.poll(async () => (await getState(page)).connectionMode).toBe("physical");
  });

  test("a LAG over two cables records both as member links", async ({ page }) => {
    await newDocument(page);
    const a = await addDevice(page, SWITCH);
    const b = await addDevice(page, SWITCH);
    const l1 = await connect(page, a, "1", b, "1");
    const l2 = await connect(page, a, "2", b, "2");
    await connectLogical(page, a.id, b.id);

    await choose(page, "logical-kind", "lag");
    await expect(page.getByTestId("logical-protocol")).toHaveCount(0);
    await page.getByTestId(`logical-member-${l1.id}`).check();
    await page.getByTestId(`logical-member-${l2.id}`).check();
    await page.getByTestId("logical-confirm").click();

    await expect.poll(async () => (await getDoc(page)).logicalLinks.length).toBe(1);
    const link = (await getDoc(page)).logicalLinks[0];
    expect(link?.kind).toBe("lag");
    expect(link?.memberLinkIds).toEqual([l1.id, l2.id]);
  });

  test("the inspector edits a logical link and the device lists it", async ({ page }) => {
    await newDocument(page);
    const a = await addDevice(page, ROUTER);
    const b = await addDevice(page, ROUTER);
    await connectLogical(page, a.id, b.id);
    await page.getByTestId("logical-confirm").click();
    await expect.poll(async () => (await getDoc(page)).logicalLinks.length).toBe(1);
    const id = (await getDoc(page)).logicalLinks[0]?.id;

    await page.getByTestId("logical-link-label").fill("edited");
    await page.getByTestId("logical-link-label").blur();
    await expect.poll(async () => (await getDoc(page)).logicalLinks[0]?.label).toBe("edited");
    await page.getByTestId("logical-interface-0").fill("wg0");
    await page.getByTestId("logical-interface-0").blur();
    await expect
      .poll(async () => (await getDoc(page)).logicalLinks[0]?.endpoints[0]?.interfaceName)
      .toBe("wg0");

    await page.getByTestId("logical-endpoint-0").click();
    await expect(page.getByTestId(`device-logical-${id}`)).toBeVisible();
    await page.getByTestId(`device-logical-${id}`).click();
    await expect(page.getByTestId("inspector-logical")).toBeVisible();
    await page.getByTestId("logical-delete").click();
    await expect.poll(async () => (await getDoc(page)).logicalLinks.length).toBe(0);
  });

  test("layers: the logical layer and the hosting layer can be hidden", async ({ page }) => {
    await page.goto("/edit/example-homelab");
    const vpn = page.getByTestId("logical-edge-vpn-wg");
    await expect(vpn).toBeAttached();
    await expect(page.getByTestId("device-node-vm-gitea")).toBeVisible();
    const cables = page.locator('[data-testid^="cable-edge-"]');
    const cableCount = await cables.count();
    expect(cableCount).toBeGreaterThan(0);

    await page.getByTestId("layer-logical").click();
    await expect(page.getByTestId("layer-logical")).toHaveAttribute("aria-pressed", "false");
    await expect(vpn).toHaveCount(0);
    expect((await getDoc(page)).views[0]?.layers?.logical).toBe(false);
    expect(await cables.count()).toBe(cableCount);

    await page.getByTestId("layer-logical").click();
    await expect(page.getByTestId("layer-logical")).toHaveAttribute("aria-pressed", "true");
    await expect(vpn).toBeAttached();

    await page.getByTestId("layer-hosting").click();
    await expect(page.getByTestId("device-node-vm-gitea")).toHaveCount(0);
    await expect(page.getByTestId("device-node-pve01")).toBeVisible();
    await page.getByTestId("layer-hosting").click();
    await expect(page.getByTestId("device-node-vm-gitea")).toBeVisible();

    await page.getByTestId("layer-physical").click();
    await expect(cables).toHaveCount(0);
    await expect(vpn).toBeAttached();
    await page.getByTestId("toolbar-undo").click();
    await expect(cables.first()).toBeVisible();
  });

  test("hidden entities leave the selection", async ({ page }) => {
    await page.goto("/edit/example-homelab");
    await expect(page.getByTestId("logical-edge-vpn-wg")).toBeAttached();
    // gw -> inspector lists its logical links -> select the VPN
    await page.getByTestId("device-node-gw").locator(".ns-node-header").click();
    await page.getByTestId("device-logical-vpn-wg").click();
    await expect
      .poll(async () => (await getState(page)).selection.logicalLinkIds)
      .toEqual(["vpn-wg"]);
    await page.getByTestId("layer-logical").click();
    await expect.poll(async () => (await getState(page)).selection.logicalLinkIds).toEqual([]);
    await expect(page.getByTestId("inspector-document")).toBeVisible();
    // select all skips hidden logical links
    await page.keyboard.press("ControlOrMeta+a");
    await expect
      .poll(async () => (await getState(page)).selection.deviceIds.length)
      .toBeGreaterThan(0);
    expect((await getState(page)).selection.logicalLinkIds).toEqual([]);
  });

  test("physical mode cannot start from a logical handle; logical mode cannot connect ports", async ({
    page,
  }) => {
    await newDocument(page);
    const a = await addDevice(page, ROUTER);
    const b = await addDevice(page, ROUTER);
    const before = await getDoc(page);

    // physical mode: dragging between logical handles does nothing
    await dragBetween(page, logicalHandle(page, a.id), logicalHandle(page, b.id));
    await expect(page.getByTestId("logical-dialog")).toBeHidden();
    const unchanged = await getDoc(page);
    expect(unchanged.links).toEqual(before.links);
    expect(unchanged.logicalLinks).toEqual(before.logicalLinks);

    // logical mode: dragging between ports does not create a cable
    await page.getByTestId("connection-mode-logical").click();
    const port = (d: typeof a, name: string) =>
      page.getByTestId(`port-${d.id}-${d.ports.find((p) => p.name === name)?.id}`);
    await dragBetween(page, port(a, "LAN1"), port(b, "LAN1"));
    await expect(page.getByTestId("logical-dialog")).toBeHidden();
    expect((await getDoc(page)).links).toEqual([]);
    expect((await getDoc(page)).logicalLinks).toEqual([]);
  });
});
