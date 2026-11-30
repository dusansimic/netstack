import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

async function openExample(page: Page) {
  await page.goto("/edit/example-home");
  await expect(page.getByTestId("canvas")).toBeVisible();
  await expect(page.getByTestId("doc-id")).toHaveText("example-home");
}

async function exportAs(page: Page, item: "export-png" | "export-svg" | "export-json") {
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("toolbar-export").click();
  await page.getByTestId(item).click();
  const download = await downloadPromise;
  const path = await download.path();
  return { name: download.suggestedFilename(), data: await readFile(path) };
}

test("exports PNG", async ({ page }) => {
  await openExample(page);
  const { name, data } = await exportAs(page, "export-png");
  expect(name).toMatch(/\.png$/);
  expect(data.length).toBeGreaterThan(1000);
  expect([...data.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});

test("exports SVG containing device names", async ({ page }) => {
  await openExample(page);
  const name = await page.evaluate(() => window.__netstack?.getDocument().devices[0]?.name);
  expect(name).toBeTruthy();
  const { name: file, data } = await exportAs(page, "export-svg");
  expect(file).toMatch(/\.svg$/);
  const text = data.toString("utf8");
  expect(text).toContain("<svg");
  expect(text).toContain(name as string);
});

test("exports JSON copy", async ({ page }) => {
  await openExample(page);
  const { name, data } = await exportAs(page, "export-json");
  expect(name).toMatch(/\.netstack\.json$/);
  expect(JSON.parse(data.toString("utf8")).document.id).toBe("example-home");
});
