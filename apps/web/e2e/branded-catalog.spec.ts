import { expect, test } from "@playwright/test";
import { addDevice, getDoc, newDocument } from "./helpers";

const CRS326 = "mikrotik/crs326-24g-2s-plus-in";

test.describe("branded catalog", () => {
  test("palette lists vendors after the lazy chunk loads and places a branded device", async ({
    page,
  }) => {
    await newDocument(page);
    const mikrotik = page.getByTestId("palette-vendor-mikrotik");
    await expect(mikrotik).toBeVisible();
    await expect(page.getByTestId("palette-vendor-tp-link")).toBeVisible();
    // Closed by default: the item is in the DOM but hidden.
    await expect(page.getByTestId(`palette-item-${CRS326}`)).toBeHidden();
    await mikrotik.locator("summary").click();
    await expect(page.getByTestId(`palette-item-${CRS326}`)).toBeVisible();
    // Generic groups stay above the Vendors section.
    const generic = await page.getByTestId("palette-group-switching").boundingBox();
    const vendors = await page.getByTestId("palette-vendors").boundingBox();
    expect(generic && vendors && generic.y < vendors.y).toBe(true);
  });

  test("filter finds a branded model by model text and opens its vendor group", async ({
    page,
  }) => {
    await newDocument(page);
    await page.getByTestId("palette-filter").fill("crs326");
    await expect(page.getByTestId(`palette-item-${CRS326}`)).toBeVisible();
    await expect(page.getByTestId("palette-item-generic/switch")).toHaveCount(0);
    await page.getByTestId("palette-filter").fill("tp-link");
    await expect(page.getByTestId("palette-item-tp-link/tl-sg108e")).toBeVisible();
    await expect(page.getByTestId(`palette-item-${CRS326}`)).toHaveCount(0);
  });

  test("placing a branded device needs no dialog and creates its real ports", async ({ page }) => {
    await newDocument(page);
    await page.getByTestId("palette-filter").fill("crs326");
    const device = await addDevice(page, CRS326);
    expect(device.ports).toHaveLength(27);
    expect(device.ports.slice(0, 2).map((p) => p.name)).toEqual(["ether1", "ether2"]);
    expect(device.ports.map((p) => p.name)).toContain("sfp-sfpplus2");
    expect(device.catalogRef?.catalogId).toBe(CRS326);
    expect(device.vendor).toBe("MikroTik");
    await expect(page.getByTestId("place-dialog")).toHaveCount(0);
    expect((await getDoc(page)).devices).toHaveLength(1);
  });

  test("branded device can be dragged onto the canvas", async ({ page }) => {
    await newDocument(page);
    await page.getByTestId("palette-filter").fill("crs326");
    await page
      .getByTestId(`palette-item-${CRS326}`)
      .dragTo(page.getByTestId("canvas"), { targetPosition: { x: 200, y: 150 } });
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
    expect((await getDoc(page)).devices[0]?.ports).toHaveLength(27);
  });

  test("/catalog filters by vendor and SFP and shows the detail sheet", async ({ page }) => {
    await page.goto("/catalog");
    await page.getByTestId("catalog-filter-vendor-MikroTik").click();
    await page.getByTestId("catalog-filter-sfp").click();
    await expect(page).toHaveURL(/vendor=MikroTik/);
    await expect(page).toHaveURL(/sfp=1/);
    await expect(page.getByTestId(`catalog-row-${CRS326}`)).toBeVisible();
    await expect(page.getByTestId(`catalog-row-${CRS326}`)).toContainText("24× RJ45 · 2× SFP+");
    await expect(page.getByTestId("catalog-row-generic/switch")).toHaveCount(0);

    await page.getByTestId(`catalog-open-${CRS326}`).click();
    const detail = page.getByTestId("catalog-detail");
    await expect(detail).toBeVisible();
    await expect(detail.getByTestId("faceplate-preview")).toBeVisible();
    await expect(detail.getByTestId("catalog-ports").locator("tbody tr")).toHaveCount(27);
    const link = detail.getByTestId("catalog-source-link");
    await expect(link).toHaveAttribute("href", /^https:\/\/mikrotik\.com\//);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await expect(detail.getByTestId("catalog-netbox-credit")).toHaveText(
      "Data: NetBox devicetype-library (CC0)",
    );

    const download = page.waitForEvent("download");
    await detail.getByTestId("catalog-download").click();
    expect((await download).suggestedFilename()).toBe(
      "mikrotik-crs326-24g-2s-plus-in.device-type.json",
    );
    await page.keyboard.press("Escape");
    await expect(detail).toBeHidden();
  });

  test("/catalog opens an entry from the URL and text filter narrows the table", async ({
    page,
  }) => {
    await page.goto(`/catalog?id=${encodeURIComponent(CRS326)}`);
    await expect(page.getByTestId("catalog-detail")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("catalog-detail")).toBeHidden();
    await expect(page).not.toHaveURL(/id=/);
    await page.getByTestId("catalog-filter-text").fill("sg108e");
    await expect(page.getByTestId("catalog-row-tp-link/tl-sg108e")).toBeVisible();
    await expect(page.getByTestId(`catalog-row-${CRS326}`)).toHaveCount(0);
  });
});
