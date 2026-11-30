import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { getDoc, getState } from "./helpers";

async function openCampusTables(page: Page) {
  await page.goto("/edit/example-campus");
  await expect(page.getByTestId("canvas")).toBeVisible();
  await expect(page.getByTestId("doc-id")).toHaveText("example-campus");
  await page.getByTestId("view-tables").click();
  await expect(page.getByTestId("tables-view")).toBeVisible();
}

/** Parses RFC 4180 CSV text (BOM stripped) into rows of fields. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\r" && text[i + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
    } else field += c;
  }
  if (field || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

test.describe("tables view", () => {
  test("exports the campus cable schedule as CSV", async ({ page }) => {
    await openCampusTables(page);
    const doc = await getDoc(page);
    await page.getByTestId("tables-tab-cables").click();
    await expect(page.getByTestId("table-cables")).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("tables-export-csv").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/-cables\.csv$/);
    const raw = (await readFile(await download.path())).toString("utf8");
    expect(raw.startsWith("﻿")).toBe(true);
    expect(raw).toContain("\r\n");

    const rows = parseCsv(raw.slice(1));
    const header = rows[0] ?? [];
    for (const h of ["A device", "A port", "B device", "B port", "Medium", "Category", "Length"]) {
      expect(header.some((x) => x.startsWith(h))).toBe(true);
    }
    expect(rows.length - 1).toBe(doc.links.length);
    for (const r of rows.slice(1)) expect(r).toHaveLength(header.length);
  });

  test("exports all cables from the Export menu", async ({ page }) => {
    await page.goto("/edit/example-campus");
    await expect(page.getByTestId("canvas")).toBeVisible();
    const doc = await getDoc(page);
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("toolbar-export").click();
    await page.getByTestId("export-cables-csv").click();
    const download = await downloadPromise;
    const rows = parseCsv((await readFile(await download.path())).toString("utf8").slice(1));
    expect(rows.length - 1).toBe(doc.links.length);
  });

  test("sorts by length, ascending then descending", async ({ page }) => {
    await openCampusTables(page);
    await page.getByTestId("tables-tab-cables").click();
    const header = page.getByTestId("tables-sort-lengthM");
    const lengths = async () =>
      (await page.locator('[data-testid="tables-row"] td:nth-child(8)').allTextContents())
        .filter((t) => t !== "")
        .map(Number);

    await header.click();
    const asc = await lengths();
    expect(asc.length).toBeGreaterThan(3);
    expect(asc).toEqual([...asc].sort((a, b) => a - b));

    await header.click();
    await expect(page.getByRole("columnheader", { name: /Length/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    const desc = await lengths();
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
    expect(desc[0]).toBeGreaterThanOrEqual(asc.at(-1) ?? 0);

    await header.click();
    await expect(page.getByRole("columnheader", { name: /Length/ })).toHaveAttribute(
      "aria-sort",
      "none",
    );
  });

  test("filters rows", async ({ page }) => {
    await openCampusTables(page);
    const doc = await getDoc(page);
    await page.getByTestId("tables-tab-devices").click();
    await expect(page.getByTestId("tables-count")).toHaveText(`${doc.devices.length} rows`);
    const name = doc.devices[3]?.name ?? "";
    await page.getByTestId("tables-filter").fill(name.toUpperCase());
    await expect(page.getByTestId("tables-count")).toContainText(`of ${doc.devices.length} rows`);
    await expect(page.getByTestId("tables-row").first()).toContainText(name);
  });

  test("the ports table is virtualized", async ({ page }) => {
    await openCampusTables(page);
    const doc = await getDoc(page);
    await page.getByTestId("tables-tab-ports").click();
    const ports = doc.devices.reduce((n, d) => n + d.ports.length, 0);
    await expect(page.getByTestId("tables-count")).toHaveText(`${ports} rows`);
    const rendered = await page.getByTestId("tables-row").count();
    expect(rendered).toBeGreaterThan(5);
    expect(rendered).toBeLessThan(ports);
  });

  test("row click selects the link, toggling back shows the canvas", async ({ page }) => {
    await openCampusTables(page);
    await page.getByTestId("tables-tab-cables").click();
    const row = page.getByTestId("tables-row").nth(2);
    const key = await row.getAttribute("data-row-key");
    await row.click();
    await expect(page.getByTestId("inspector-link")).toBeVisible();
    expect((await getState(page)).selection.linkIds).toEqual([key]);
    await expect(row).toHaveAttribute("data-state", "selected");

    await page.getByTestId("view-canvas").click();
    await expect(page.getByTestId("tables-view")).toBeHidden();
    await expect(page.getByTestId("canvas")).toBeVisible();
    await expect(page.getByTestId("inspector-link")).toBeVisible();
    await page.getByTestId("view-tables").click();
    await expect(page.getByTestId("tables-view")).toBeVisible();
    await expect(page.getByTestId("tables-tab-cables")).toHaveAttribute("data-state", "active");
  });

  test("double-click shows the device on the canvas", async ({ page }) => {
    await openCampusTables(page);
    const row = page.getByTestId("tables-row").nth(1);
    const key = await row.getAttribute("data-row-key");
    await row.dblclick();
    await expect(page.getByTestId("tables-view")).toBeHidden();
    expect((await getState(page)).selection.deviceIds).toEqual([key]);
    await expect(page.getByTestId(`device-node-${key}`)).toBeInViewport();
  });
});
