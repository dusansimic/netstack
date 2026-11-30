import { expect, test } from "@playwright/test";

test("home renders and navigates to /format via link", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Netstack" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Format" })
    .click();
  await expect(page).toHaveURL(/\/format$/);
  await expect(page.getByRole("heading", { name: "File format" })).toBeVisible();
});

test("deep link /edit/abc works", async ({ page }) => {
  await page.goto("/edit/abc");
  await expect(page.getByRole("heading", { name: "Editor" })).toBeVisible();
  await expect(page.getByTestId("doc-id")).toHaveText("abc");
});

test("unknown route shows 404", async ({ page }) => {
  await page.goto("/nope/nothing");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("publishes the JSON Schema at its $id URL", async ({ request }) => {
  const res = await request.get("/schema/v1/netstack.schema.json");
  expect(res.ok()).toBe(true);
  const schema = await res.json();
  expect(schema.$id).toBe("https://netstack.d4s4.xyz/schema/v1/netstack.schema.json");
});
