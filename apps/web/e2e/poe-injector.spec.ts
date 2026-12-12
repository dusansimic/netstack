import { expect, test } from "@playwright/test";
import { addDevice, connect, getDoc, newDocument, SWITCH } from "./helpers";

const INJECTOR = "generic/poe-injector";
const AP = "generic/access-point";
const SEM103 = '[data-testid="problem-item"][data-code="SEM103"]';

test.describe("PoE injector", () => {
  test("injects PoE between a plain switch and an access point", async ({ page }) => {
    await newDocument(page);
    await expect(page.getByText("Power", { exact: true })).toBeVisible();
    await expect(page.getByTestId(`palette-item-${INJECTOR}`)).toBeVisible();

    const sw = await addDevice(page, SWITCH);
    const inj = await addDevice(page, INJECTOR);
    const ap = await addDevice(page, AP);
    expect(inj.ports).toHaveLength(2);

    await connect(page, sw, "1", inj, "LAN1");
    await connect(page, inj, "PoE1", ap, "eth0");
    await expect(page.getByTestId("problem-status")).toHaveAttribute("data-status", "valid");
    await expect(page.locator(SEM103)).toHaveCount(0);
  });

  test("an access point cabled to a plain switch port raises SEM103", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const ap = await addDevice(page, AP);
    await connect(page, sw, "1", ap, "eth0");
    await expect(page.locator(SEM103)).toHaveCount(1);
  });

  test("the inspector grows the injector to four pairs", async ({ page }) => {
    await newDocument(page);
    const inj = await addDevice(page, INJECTOR);
    const input = page.getByTestId("port-count-pairs");
    await expect(input).toHaveValue("1");
    await input.fill("4");
    await input.press("Tab");
    await expect(input).toHaveValue("4");
    await expect
      .poll(async () => (await getDoc(page)).devices.find((d) => d.id === inj.id)?.ports.length)
      .toBe(8);
  });
});
