import { expect, type Page, test } from "@playwright/test";
import {
  addDevice,
  connect,
  getDoc,
  getState,
  groupOffsetFromCanvasCenter,
  newDocument,
  placeWithCounts,
  ROUTER,
  SW_24_4,
  SWITCH,
} from "./helpers";

const GROUP_ITEM = '[data-testid="problem-item"]';

/** Pans the canvas far enough that the (few) devices are no longer rendered. */
async function panAway(page: Page, deviceId: string) {
  const canvas = await page.getByTestId("canvas").boundingBox();
  if (!canvas) throw new Error("no canvas");
  // top strip of the canvas: no controls, minimap or nodes there
  const y = canvas.y + 12;
  for (let i = 0; i < 4; i++) {
    await page.mouse.move(canvas.x + canvas.width * 0.1, y);
    await page.mouse.down();
    await page.mouse.move(canvas.x + canvas.width * 0.9, y, { steps: 6 });
    await page.mouse.up();
  }
  await expect(page.getByTestId(`device-node-${deviceId}`)).toHaveCount(0);
}

/** A router (rj45) cabled to an SFP+ cage without module: SEM101. */
async function mismatchedLink(page: Page) {
  const sw = await placeWithCounts(page, SWITCH, SW_24_4);
  const rt = await addDevice(page, ROUTER);
  const link = await connect(page, rt, "LAN1", sw, "SFP+1");
  return { sw, rt, link };
}

test.describe("problems panel", () => {
  test("a fresh document is valid", async ({ page }) => {
    await newDocument(page);
    await expect(page.getByTestId("problem-status")).toHaveText("✔ valid");
    await expect(page.getByTestId("problem-status")).toHaveAttribute("data-status", "valid");
    await expect(page.getByTestId("problems-list")).toContainText("No problems found.");
    await expect(page.getByTestId("count-error")).toHaveText("0 errors");
    await expect(page.getByTestId("count-warning")).toHaveText("0 warnings");
  });

  test("a connector mismatch shows SEM101 and turns the toolbar status to a warning", async ({
    page,
  }) => {
    await newDocument(page);
    const { link } = await mismatchedLink(page);

    const item = page.locator(`${GROUP_ITEM}[data-code="SEM101"]`);
    await expect(item).toHaveCount(1);
    await expect(item).toContainText("Incompatible connectors");
    await expect(item).toHaveAttribute("data-severity", "warning");
    await expect(page.getByTestId("problem-status")).toHaveAttribute("data-status", "warning");
    await expect(page.getByTestId("problem-status")).toHaveText("⚠ 1 warning");
    await expect(page.getByTestId("count-warning")).toHaveText("1 warning");
    await expect(page.getByTestId("problems-group-warning")).toBeVisible();
    // the two unconnected-device infos (SEM201) are gone: both devices have a link now
    await expect(page.getByTestId("problems-group-info")).toHaveCount(0);
    expect((await getState(page)).problemCodes).toEqual(["SEM101"]);

    // fixing the document clears it: removing the cable leaves two unlinked devices (info only)
    await page.keyboard.press("Escape");
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).links.length).toBe(0);
    await expect(item).toHaveCount(0);
    await expect(page.getByTestId("problem-status")).toHaveText("✔ valid");
    await expect(page.getByTestId("count-info")).toHaveText("2 info");
    await page.getByTestId("toolbar-redo").click();
    await expect(item).toHaveCount(1);
    expect((await getDoc(page)).links[0]?.id).toBe(link.id);
  });

  test("problems are recomputed after edits, not on every keystroke", async ({ page }) => {
    await newDocument(page);
    await placeWithCounts(page, SWITCH, SW_24_4);
    // a lone device is an info (SEM201) right after the debounce
    await expect.poll(async () => (await getState(page)).problemCodes).toEqual(["SEM201"]);
    await expect(page.getByTestId("count-info")).toHaveText("1 info");
    await expect(page.getByTestId("problem-status")).toHaveText("✔ valid");
  });

  test("clicking a problem selects its link and devices and centers the view on them", async ({
    page,
  }) => {
    await newDocument(page);
    const { sw, rt, link } = await mismatchedLink(page);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await getState(page)).selection.linkIds).toEqual([]);
    await panAway(page, rt.id);

    await page.locator(`${GROUP_ITEM}[data-code="SEM101"]`).click();
    await expect
      .poll(async () => (await getState(page)).selection)
      .toEqual({
        deviceIds: expect.arrayContaining([sw.id, rt.id]),
        linkIds: [link.id],
        logicalLinkIds: [],
        groupIds: [],
      });
    await expect(page.getByTestId("inspector-multi")).toBeVisible();
    const swNode = page.getByTestId(`device-node-${sw.id}`);
    const rtNode = page.getByTestId(`device-node-${rt.id}`);
    await expect(swNode).toBeVisible();
    await expect(rtNode).toBeVisible();
    // the two devices are centered together in the canvas
    const { dx, dy } = await groupOffsetFromCanvasCenter(page, [swNode, rtNode]);
    expect(Math.abs(dx)).toBeLessThan(40);
    expect(Math.abs(dy)).toBeLessThan(40);
  });

  test("hovering a problem explains the rule", async ({ page }) => {
    await newDocument(page);
    await mismatchedLink(page);
    await page.locator(`${GROUP_ITEM}[data-code="SEM101"]`).hover();
    const tip = page.getByRole("tooltip").first();
    await expect(tip).toContainText("SEM101");
    await expect(tip).toContainText("Incompatible connectors");
    await expect(tip).toContainText("cannot be physically connected");
  });

  test("the panel collapses and expands, keeping the counts in the header", async ({ page }) => {
    await newDocument(page);
    await mismatchedLink(page);
    const panel = page.getByTestId("problems-panel");
    await expect(panel).toHaveAttribute("data-open", "true");
    await expect(page.getByTestId("problems-list")).toBeVisible();
    await page.getByTestId("problems-toggle").click();
    await expect(panel).toHaveAttribute("data-open", "false");
    await expect(page.getByTestId("problems-list")).toHaveCount(0);
    await expect(page.getByTestId("count-warning")).toHaveText("1 warning");
    // the toolbar status reopens it
    await page.getByTestId("problem-status").click();
    await expect(panel).toHaveAttribute("data-open", "true");
    await expect(page.locator(GROUP_ITEM)).toHaveCount(1);
  });

  test("an example document is validated as soon as it opens", async ({ page }) => {
    await page.goto("/edit/example-homelab");
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    await expect(page.getByTestId("problems-panel")).toBeVisible();
    await expect(page.getByTestId("problem-status")).toHaveAttribute("data-status", "valid");
    await expect(page.getByTestId("count-error")).toHaveText("0 errors");
  });
});
