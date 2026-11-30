import { expect, type Page, test } from "@playwright/test";
import {
  addDevice,
  box,
  deviceById,
  dragNodeBy,
  getDoc,
  getState,
  newDocument,
  nodeOf,
} from "./helpers";

test.use({ viewport: { width: 1600, height: 1000 } });

const HYPERVISOR = "generic/hypervisor";
const VM = "generic/vm";

/** Adds a hypervisor and drops a VM from the palette on it; returns both. */
async function hostWithGuest(page: Page) {
  await newDocument(page);
  const hv = await addDevice(page, HYPERVISOR);
  const host = page.getByTestId(`device-node-${hv.id}`);
  await page.getByTestId(`palette-item-${VM}`).dragTo(host, { targetPosition: { x: 60, y: 60 } });
  await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
  const vm = (await getDoc(page)).devices.at(-1);
  if (!vm) throw new Error("no vm");
  expect(vm.hostId).toBe(hv.id);
  return { hv, vm, hostNode: host, vmNode: page.getByTestId(`device-node-${vm.id}`) };
}

test.describe("hosting", () => {
  test("dragging a VM out of its host asks first; cancel keeps it hosted and in place", async ({
    page,
  }) => {
    const { hv, vm, hostNode, vmNode } = await hostWithGuest(page);
    const placed = await nodeOf(page, vm.id);
    const hostBox = await box(hostNode);
    await dragNodeBy(page, vmNode, 0, hostBox.height + 160, { x: 10, y: 12 });
    await expect(page.getByTestId("detach-dialog")).toBeVisible();
    await expect(page.getByTestId("detach-dialog")).toContainText(
      `Detach ${vm.name} from ${hv.name}`,
    );
    // nothing is written before the answer
    expect((await deviceById(page, vm.id))?.hostId).toBe(hv.id);

    await page.getByTestId("detach-cancel").click();
    await expect(page.getByTestId("detach-dialog")).toBeHidden();
    expect((await deviceById(page, vm.id))?.hostId).toBe(hv.id);
    expect(await nodeOf(page, vm.id)).toMatchObject({
      x: placed?.x,
      y: placed?.y,
      parentRef: hv.id,
    });
    // back inside the host on screen
    const vb = await box(vmNode);
    const hb = await box(hostNode);
    expect(vb.y).toBeGreaterThanOrEqual(hb.y);
    expect(vb.y + vb.height).toBeLessThanOrEqual(hb.y + hb.height + 1);
    expect((await getState(page)).canUndo).toBe(true); // only the placements are in history
  });

  test("confirming the detach removes hostId and moves the VM out; undo restores it", async ({
    page,
  }) => {
    const { hv, vm, hostNode, vmNode } = await hostWithGuest(page);
    const hostBox = await box(hostNode);
    await dragNodeBy(page, vmNode, 0, hostBox.height + 160, { x: 10, y: 12 });
    await page.getByTestId("detach-confirm").click();
    await expect(page.getByTestId("detach-dialog")).toBeHidden();
    await expect.poll(async () => (await deviceById(page, vm.id))?.hostId).toBeUndefined();
    expect((await nodeOf(page, vm.id))?.parentRef).toBeUndefined();
    const vb = await box(vmNode);
    expect(vb.y).toBeGreaterThan(hostBox.y + hostBox.height);

    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await deviceById(page, vm.id))?.hostId).toBe(hv.id);
    expect((await nodeOf(page, vm.id))?.parentRef).toBe(hv.id);
    await page.getByTestId("toolbar-redo").click();
    await expect.poll(async () => (await deviceById(page, vm.id))?.hostId).toBeUndefined();
  });

  test("the inspector's Detach from host does the same without dragging", async ({ page }) => {
    const { hv, vm, vmNode } = await hostWithGuest(page);
    await vmNode.click({ position: { x: 10, y: 12 } });
    await expect(page.getByTestId("device-host")).toContainText(hv.name);
    // placement edits are not offered for hosted devices
    await expect(page.getByTestId("device-placement-group")).toBeDisabled();
    await expect(page.getByTestId("device-rack-group")).toBeDisabled();
    await page.getByTestId("device-detach").click();
    await expect.poll(async () => (await deviceById(page, vm.id))?.hostId).toBeUndefined();
    expect((await nodeOf(page, vm.id))?.parentRef).toBeUndefined();
    await expect(page.getByTestId("device-detach")).toHaveCount(0);
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await deviceById(page, vm.id))?.hostId).toBe(hv.id);
  });

  test("dragging a free VM onto a hypervisor hosts it and the host grows", async ({ page }) => {
    await newDocument(page);
    const hv = await addDevice(page, HYPERVISOR);
    await page.getByTestId(`palette-item-${VM}`).dblclick();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    const vm = (await getDoc(page)).devices.at(-1);
    if (!vm) throw new Error("no vm");
    expect(vm.hostId).toBeUndefined();
    const hostNode = page.getByTestId(`device-node-${hv.id}`);
    const vmNode = page.getByTestId(`device-node-${vm.id}`);
    const a = await box(vmNode);
    const h = await box(hostNode);
    await dragNodeBy(
      page,
      vmNode,
      h.x + h.width / 2 - (a.x + a.width / 2),
      h.y + h.height / 2 - (a.y + a.height / 2),
      { x: 10, y: 12 },
    );
    await expect.poll(async () => (await deviceById(page, vm.id))?.hostId).toBe(hv.id);
    expect(await nodeOf(page, vm.id)).toMatchObject({ parentRef: hv.id, display: "compact" });
    const host = await nodeOf(page, hv.id);
    const guest = await nodeOf(page, vm.id);
    expect(host?.height).toBeGreaterThanOrEqual((guest?.y ?? 0) + 12);
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await deviceById(page, vm.id))?.hostId).toBeUndefined();
  });
});
