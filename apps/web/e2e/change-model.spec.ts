import { expect, test } from "@playwright/test";
import {
  addDevice,
  clickNodeBody,
  connect,
  getDoc,
  newDocument,
  placeWithCounts,
  SWITCH,
} from "./helpers";

const SG108E = "tp-link/tl-sg108e";

test.describe("change model", () => {
  test("generic switch becomes a TL-SG108E, keeps its cables, and undo restores it", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await placeWithCounts(page, SWITCH, { rj45: 8, sfp: 0 });
    const pc1 = await addDevice(page, "generic/pc");
    const pc2 = await addDevice(page, "generic/pc");
    await connect(page, sw, "1", pc1, "eth0");
    await connect(page, sw, "2", pc2, "eth0");
    const before = await getDoc(page);
    const portIds = before.devices.find((d) => d.id === sw.id)?.ports.map((p) => p.id) ?? [];

    await clickNodeBody(page, sw.id);
    await page.getByTestId("inspector-change-model").click();
    await expect(page.getByTestId("change-model-dialog")).toBeVisible();
    await page.getByTestId("change-model-search").fill("sg108e");
    await page.getByTestId(`change-model-item-${SG108E}`).click();

    // Review step: the two cabled ports are listed, both kept.
    await expect(page.getByTestId("faceplate-preview")).toBeVisible();
    await expect(page.getByTestId("change-model-table").locator("tbody tr")).toHaveCount(2);
    await expect(page.getByTestId(`change-model-status-${portIds[0]}`)).toHaveText("kept");
    await expect(page.getByTestId(`change-model-status-${portIds[1]}`)).toHaveText("kept");
    await expect(page.getByTestId("change-model-effects")).toContainText("0 cables");
    await page.getByTestId("change-model-apply").click();
    await expect(page.getByTestId("change-model-dialog")).toBeHidden();

    const after = await getDoc(page);
    const changed = after.devices.find((d) => d.id === sw.id);
    expect(changed?.catalogRef?.catalogId).toBe(SG108E);
    expect(changed?.name).toBe(sw.name);
    expect(changed?.ports).toHaveLength(8);
    expect(changed?.ports.map((p) => p.id)).toEqual(portIds);
    expect(changed?.ports.slice(0, 2).map((p) => p.name)).toEqual(["Port 1", "Port 2"]);
    expect(after.links.map((l) => l.id)).toEqual(before.links.map((l) => l.id));
    expect(after.links.map((l) => l.a.portId)).toEqual([portIds[0], portIds[1]]);
    await expect(page.getByTestId("problem-status")).toHaveAttribute("data-status", "valid");

    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(async () => {
        const d = (await getDoc(page)).devices.find((x) => x.id === sw.id);
        return d?.catalogRef?.catalogId;
      })
      .toBe(SWITCH);
    const undone = await getDoc(page);
    expect(undone.links).toHaveLength(2);
    expect(undone.devices.find((d) => d.id === sw.id)?.ports.map((p) => p.name)).toEqual(
      before.devices.find((d) => d.id === sw.id)?.ports.map((p) => p.name),
    );
  });

  test("a model with fewer ports warns about removed cables and the user can remap", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await placeWithCounts(page, SWITCH, { rj45: 8, sfp: 0 });
    const pc = await addDevice(page, "generic/pc");
    await connect(page, sw, "7", pc, "eth0");
    await clickNodeBody(page, sw.id);
    await page.getByTestId("inspector-change-model").click();
    await page.getByTestId("change-model-search").fill("sg105e");
    await page.getByTestId("change-model-item-tp-link/tl-sg105e").click();
    const portId = (await getDoc(page)).devices.find((d) => d.id === sw.id)?.ports[6]?.id ?? "";
    await expect(page.getByTestId(`change-model-status-${portId}`)).toHaveText("removed");
    await expect(page.getByTestId("change-model-effects")).toContainText("1 cable");
    // Remap the cable to the first port of the new model.
    await page.getByTestId(`change-model-target-${portId}`).click();
    await page.getByTestId("change-model-option-0").click();
    await expect(page.getByTestId(`change-model-status-${portId}`)).toHaveText("kept");
    await expect(page.getByTestId("change-model-effects")).toContainText("0 cables");
    await page.getByTestId("change-model-apply").click();
    const after = await getDoc(page);
    expect(after.links).toHaveLength(1);
    expect(after.devices.find((d) => d.id === sw.id)?.ports).toHaveLength(5);
  });
});
