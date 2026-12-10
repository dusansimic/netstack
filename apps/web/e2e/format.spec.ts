import { expect, test } from "@playwright/test";

test("/format renders the documentation", async ({ page }) => {
  await page.goto("/format");
  await expect(page.getByRole("heading", { level: 1, name: "File format" })).toBeVisible();
  await expect(page.getByTestId("format-version")).toHaveText("1.2.0");
  for (const name of ["Device", "Port", "Link"]) {
    const def = page.getByTestId(`format-def-${name}`);
    await expect(def).toBeVisible();
    expect(await def.locator("tbody tr").count()).toBeGreaterThan(2);
  }
  await expect(page.getByTestId("format-def-DeviceType")).toBeVisible();
  for (const name of ["IpAddress", "IpRange"]) {
    await expect(page.getByTestId(`format-def-${name}`)).toBeVisible();
  }
  await expect(page.getByTestId("format-rules")).toContainText("SEM109");
  await expect(page.getByTestId("format-rules")).toContainText("SEM110");
  await expect(page.getByTestId("format-rules").locator("tbody tr").first()).toContainText(
    "SEM001",
  );
  await expect(page.getByTestId("format-example")).toContainText('"formatVersion"');
});

test("published schema links respond with JSON", async ({ page }) => {
  await page.goto("/format");
  for (const name of ["netstack", "device-type"]) {
    const href = `/schema/v1/${name}.schema.json`;
    await expect(page.locator(`a[href="${href}"]`)).toBeVisible();
    const res = await page.request.get(href);
    expect(res.status()).toBe(200);
    expect((await res.json()).$schema).toContain("json-schema.org");
  }
});

test("table of contents anchor targets the definition", async ({ page }) => {
  await page.goto("/format");
  await page
    .getByRole("navigation", { name: "Document definitions" })
    .getByRole("link", { name: "PortGroup", exact: true })
    .click();
  await expect(page).toHaveURL(/#def-PortGroup$/);
  await expect(page.locator("#def-PortGroup")).toBeInViewport();
});
