import { expect, type Page, test } from "@playwright/test";
import {
  box,
  confirmPlaceDialog,
  connect,
  type Dev,
  dragBetween,
  getDoc,
  getState,
  needsPlaceDialog,
  newDocument,
  nodeOf,
} from "./helpers";

test.use({ viewport: { width: 2000, height: 1200 } });

/** Drops a palette item (group or device) at a canvas-relative point and answers the count dialog. */
async function dropOnCanvas(page: Page, itemTestId: string, x: number, y: number) {
  await page.getByTestId(itemTestId).dragTo(page.getByTestId("canvas"), {
    targetPosition: { x, y },
  });
}

/** Drops a device template onto a node (rack, host...) at a point relative to it. */
async function dropOnto(
  page: Page,
  templateId: string,
  targetTestId: string,
  x: number,
  y: number,
) {
  await page
    .getByTestId(`palette-item-${templateId}`)
    .dragTo(page.getByTestId(targetTestId), { targetPosition: { x, y } });
  if (needsPlaceDialog(templateId)) await confirmPlaceDialog(page);
}

const deviceCount = async (page: Page) => (await getDoc(page)).devices.length;
async function expectDevices(page: Page, n: number) {
  await expect.poll(() => deviceCount(page)).toBe(n);
  const d = (await getDoc(page)).devices.at(-1);
  if (!d) throw new Error("no device");
  await expect(page.getByTestId(`device-node-${d.id}`)).toBeVisible();
  return d;
}

test("a reduced homelab built by hand: groups, rack, hosting, LAG and VPN, without errors", async ({
  page,
}) => {
  test.setTimeout(120_000); // a long UI scenario; WebKit is slow under parallel load
  await newDocument(page);

  // --- room > rack ---------------------------------------------------------------------------
  await dropOnCanvas(page, "palette-group-item-room", 40, 40);
  await expect.poll(async () => (await getDoc(page)).groups.length).toBe(1);
  const room = (await getDoc(page)).groups[0];
  if (!room) throw new Error("no room");
  await page
    .getByTestId("palette-group-item-rack")
    .dragTo(page.getByTestId(`group-node-${room.id}`), { targetPosition: { x: 40, y: 60 } });
  await expect.poll(async () => (await getDoc(page)).groups.length).toBe(2);
  const rack = (await getDoc(page)).groups[1];
  if (!rack) throw new Error("no rack");
  await page.getByTestId("group-name").fill("Rack A");
  await page.getByTestId("group-name").press("Enter");
  await expect.poll(async () => (await getDoc(page)).groups[1]?.name).toBe("Rack A");

  // --- firewall and L3 switch in the rack ----------------------------------------------------
  await dropOnto(page, "generic/firewall", `group-node-${rack.id}`, 60, 60);
  const fw = await expectDevices(page, 1);
  await dropOnto(page, "generic/switch-l3", `group-node-${rack.id}`, 60, 300);
  const sw = await expectDevices(page, 2);

  // --- hypervisor with two VMs and a container -------------------------------------------------
  await dropOnCanvas(page, "palette-item-generic/hypervisor", 640, 60);
  const hv = await expectDevices(page, 3);
  const host = page.getByTestId(`device-node-${hv.id}`);
  await page
    .getByTestId("palette-item-generic/vm")
    .dragTo(host, { targetPosition: { x: 30, y: 10 } });
  await expectDevices(page, 4);
  const w1 = (await box(host)).width;
  await page
    .getByTestId("palette-item-generic/vm")
    .dragTo(host, { targetPosition: { x: Math.max(40, w1 - 30), y: 10 } });
  await expectDevices(page, 5);
  const w2 = (await box(host)).width;
  await page
    .getByTestId("palette-item-generic/container")
    .dragTo(host, { targetPosition: { x: Math.max(40, w2 - 20), y: 10 } });
  await expectDevices(page, 6);

  // --- NAS with two cables to the switch, and a LAG over them ----------------------------------
  await dropOnCanvas(page, "palette-item-generic/nas", 640, 520);
  const nasDoc = await expectDevices(page, 7);
  const byId = async (id: string): Promise<Dev> => {
    const d = (await getDoc(page)).devices.find((x) => x.id === id);
    if (!d) throw new Error("device missing");
    return d;
  };
  const nas = await byId(nasDoc.id);
  const l3 = await byId(sw.id);
  const c1 = await connect(page, nas, "eth0", l3, "1");
  const c2 = await connect(page, nas, "eth1", l3, "2");
  await page.getByTestId("connection-mode-logical").click();
  await dragBetween(
    page,
    page.getByTestId(`logical-handle-${nas.id}`),
    page.getByTestId(`logical-handle-${l3.id}`),
  );
  await expect(page.getByTestId("logical-dialog")).toBeVisible();
  await page.getByTestId("logical-kind").click();
  await page.getByRole("option", { name: "lag", exact: true }).click();
  await page.getByTestId(`logical-member-${c1.id}`).check();
  await page.getByTestId(`logical-member-${c2.id}`).check();
  await page.getByTestId("logical-confirm").click();
  await expect.poll(async () => (await getDoc(page)).logicalLinks.length).toBe(1);

  // --- cloud service and a WireGuard VPN to the firewall ---------------------------------------
  await dropOnCanvas(page, "palette-item-generic/internet", 1000, 520);
  const cloud = await expectDevices(page, 8);
  await dragBetween(
    page,
    page.getByTestId(`logical-handle-${cloud.id}`),
    page.getByTestId(`logical-handle-${fw.id}`),
  );
  await expect(page.getByTestId("logical-dialog")).toBeVisible();
  await page.getByTestId("logical-kind").click();
  await page.getByRole("option", { name: "vpn", exact: true }).click();
  await page.getByTestId("logical-protocol").fill("wireguard");
  await page.getByTestId("logical-confirm").click();
  await expect.poll(async () => (await getDoc(page)).logicalLinks.length).toBe(2);
  await page.getByTestId("connection-mode-physical").click();

  // --- the document -----------------------------------------------------------------------------
  const doc = await getDoc(page);
  const group = (id: string) => doc.groups.find((g) => g.id === id);
  const device = (id: string) => doc.devices.find((d) => d.id === id);
  expect(group(rack.id)).toMatchObject({
    kind: "rack",
    name: "Rack A",
    parentId: room.id,
    heightU: 42,
  });
  expect(group(room.id)?.parentId).toBeUndefined();
  const fwRack = device(fw.id)?.rack;
  const swRack = device(sw.id)?.rack;
  expect(fwRack).toMatchObject({ groupId: rack.id, uHeight: 1, face: "front" });
  expect(swRack).toMatchObject({ groupId: rack.id, uHeight: 1, face: "front" });
  expect(fwRack?.uStart).not.toBe(swRack?.uStart);
  expect(device(fw.id)?.groupId).toBeUndefined();
  expect((await nodeOf(page, fw.id))?.parentRef).toBe(rack.id);
  expect((await nodeOf(page, rack.id))?.parentRef).toBe(room.id);

  const guests = doc.devices.filter((d) => d.hostId === hv.id);
  expect(guests.map((g) => g.category).sort()).toEqual(["container", "vm", "vm"]);
  for (const g of guests) expect((await nodeOf(page, g.id))?.parentRef).toBe(hv.id);
  expect(device(nas.id)?.hostId).toBeUndefined();

  expect(doc.links).toHaveLength(2);
  const lag = doc.logicalLinks.find((l) => l.kind === "lag");
  const vpn = doc.logicalLinks.find((l) => l.kind === "vpn");
  expect(lag?.memberLinkIds).toEqual([c1.id, c2.id]);
  expect(lag?.endpoints.map((e) => e.deviceId).sort()).toEqual([nas.id, sw.id].sort());
  expect(vpn?.properties?.protocol).toBe("wireguard");
  expect(vpn?.endpoints.map((e) => e.deviceId)).toEqual([cloud.id, fw.id]);

  // validated: no SEM errors (the debounced run has to catch up with the last edit)
  await expect.poll(async () => (await getState(page)).errorCodes).toEqual([]);
  await expect(page.getByTestId("problem-status")).not.toHaveAttribute("data-status", "error");

  // --- hiding the logical layer hides the VPN and LAG edges only -------------------------------
  const cables = page.locator('[data-testid^="cable-edge-"]');
  await expect(cables).toHaveCount(2);
  await expect(page.getByTestId(`logical-edge-${vpn?.id}`)).toBeAttached();
  await expect(page.getByTestId(`logical-edge-${lag?.id}`)).toBeAttached();
  await page.getByTestId("layer-logical").click();
  await expect(page.getByTestId(`logical-edge-${vpn?.id}`)).toHaveCount(0);
  await expect(page.getByTestId(`logical-edge-${lag?.id}`)).toHaveCount(0);
  await expect(cables).toHaveCount(2);
  await expect(page.getByTestId(`device-node-${hv.id}`)).toBeVisible();
});
