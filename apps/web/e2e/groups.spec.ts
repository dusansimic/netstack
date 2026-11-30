import { expect, test } from "@playwright/test";
import {
  addDevice,
  addGroup,
  box,
  deviceById,
  dragNodeBy,
  dragNodeOnto,
  getDoc,
  getState,
  groupById,
  newDocument,
  nodeOf,
  SWITCH,
} from "./helpers";

test.use({ viewport: { width: 1600, height: 1000 } });

test.describe("groups and racks", () => {
  test("a rack from the palette: 42 U ruler, sized view node, one undo removes it", async ({
    page,
  }) => {
    await newDocument(page);
    const rack = await addGroup(page, "rack");
    expect(rack).toMatchObject({ kind: "rack", name: "rack-1", heightU: 42 });
    expect(await nodeOf(page, rack.id)).toMatchObject({ width: 280, height: 600 });
    await expect(page.getByTestId(`rack-ruler-${rack.id}`)).toBeVisible();
    await expect(page.locator(`[data-testid^="rack-slot-${rack.id}-"]`)).toHaveCount(42);
    // the new group is selected and shown in the inspector
    expect((await getState(page)).selection.groupIds).toEqual([rack.id]);
    await expect(page.getByTestId("inspector-group")).toBeVisible();
    await expect(page.getByTestId("group-height-u")).toHaveValue("42");

    const second = await addGroup(page, "rack");
    expect(second.name).toBe("rack-2");
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).groups.length).toBe(1);
  });

  test("dragging a switch into a rack mounts it; dragging the rack moves the switch with it", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rack = await addGroup(page, "rack");
    const swNode = page.getByTestId(`device-node-${sw.id}`);
    const rackNode = page.getByTestId(`group-node-${rack.id}`);
    await dragNodeOnto(page, swNode, rackNode);

    await expect.poll(async () => (await deviceById(page, sw.id))?.rack?.groupId).toBe(rack.id);
    const device = await deviceById(page, sw.id);
    expect(device?.rack).toMatchObject({ uStart: 1, uHeight: 1, face: "front" });
    expect(device?.groupId).toBeUndefined();
    const placed = await nodeOf(page, sw.id);
    expect(placed?.parentRef).toBe(rack.id);
    await expect(page.getByTestId(`rack-slot-${rack.id}-1`)).toHaveAttribute(
      "data-occupied",
      "true",
    );
    await expect(page.getByTestId(`rack-slot-${rack.id}-2`)).toHaveAttribute(
      "data-occupied",
      "false",
    );
    expect((await getState(page)).problemCodes).not.toContain("SEM105");

    // moving the rack moves the switch (React Flow parent), relative coordinates unchanged
    const swBefore = await box(swNode);
    const rackBefore = await box(rackNode);
    await dragNodeBy(page, rackNode, 120, 40, { x: 60, y: 14 });
    await expect
      .poll(async () => Math.round((await box(rackNode)).x - rackBefore.x))
      .toBeGreaterThan(100);
    const swAfter = await box(swNode);
    const rackAfter = await box(rackNode);
    expect(swAfter.x - swBefore.x).toBeCloseTo(rackAfter.x - rackBefore.x, 0);
    expect(swAfter.y - swBefore.y).toBeCloseTo(rackAfter.y - rackBefore.y, 0);
    const moved = await nodeOf(page, sw.id);
    expect(moved).toMatchObject({ x: placed?.x, y: placed?.y, parentRef: rack.id });
    expect((await nodeOf(page, rack.id))?.x).not.toBe(rackBefore.x);
  });

  test("dragging the switch out of the rack clears the rack placement; undo mounts it again", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rack = await addGroup(page, "rack");
    const swNode = page.getByTestId(`device-node-${sw.id}`);
    await dragNodeOnto(page, swNode, page.getByTestId(`group-node-${rack.id}`));
    await expect.poll(async () => (await deviceById(page, sw.id))?.rack?.groupId).toBe(rack.id);

    await dragNodeBy(page, swNode, -450, 0);
    await expect.poll(async () => (await deviceById(page, sw.id))?.rack).toBeUndefined();
    expect((await nodeOf(page, sw.id))?.parentRef).toBeUndefined();
    await expect(page.getByTestId(`rack-slot-${rack.id}-1`)).toHaveAttribute(
      "data-occupied",
      "false",
    );
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await deviceById(page, sw.id))?.rack?.groupId).toBe(rack.id);
    expect((await nodeOf(page, sw.id))?.parentRef).toBe(rack.id);
  });

  test("a rack dropped from the palette onto a room nests in it; a room can be dragged into a site", async ({
    page,
  }) => {
    await newDocument(page);
    const room = await addGroup(page, "room");
    const roomNode = page.getByTestId(`group-node-${room.id}`);
    await page.getByTestId("palette-group-item-rack").dragTo(roomNode, {
      targetPosition: { x: 40, y: 60 },
    });
    await expect.poll(async () => (await getDoc(page)).groups.length).toBe(2);
    const rack = (await getDoc(page)).groups.at(-1);
    expect(rack).toMatchObject({ kind: "rack", parentId: room.id });
    expect(await nodeOf(page, rack?.id ?? "")).toMatchObject({ parentRef: room.id });
    // the room grew to contain the 600 px high rack
    expect((await nodeOf(page, room.id))?.height).toBeGreaterThanOrEqual(600);
    // the rack is drawn above its room and can be clicked there
    await page.getByTestId(`group-name-${rack?.id}`).click();
    expect((await getState(page)).selection.groupIds).toEqual([rack?.id]);

    // a site next to it; drag the room into it
    const site = await addGroup(page, "site");
    const siteNode = page.getByTestId(`group-node-${site.id}`);
    await dragNodeOnto(page, roomNode, siteNode, { x: 100, y: 14 });
    await expect.poll(async () => (await groupById(page, room.id))?.parentId).toBe(site.id);
    expect((await groupById(page, rack?.id ?? ""))?.parentId).toBe(room.id);
  });

  test("a group cannot be dropped into its own child", async ({ page }) => {
    await newDocument(page);
    const room = await addGroup(page, "room");
    await page
      .getByTestId("palette-group-item-zone")
      .dragTo(page.getByTestId(`group-node-${room.id}`), {
        targetPosition: { x: 40, y: 60 },
      });
    await expect.poll(async () => (await getDoc(page)).groups.length).toBe(2);
    const zone = (await getDoc(page)).groups.at(-1);
    await dragNodeOnto(
      page,
      page.getByTestId(`group-node-${room.id}`),
      page.getByTestId(`group-node-${zone?.id}`),
      { x: 300, y: 14 },
    );
    // the room stays a top-level group; the zone stays inside it
    expect((await groupById(page, room.id))?.parentId).toBeUndefined();
    expect((await groupById(page, zone?.id ?? ""))?.parentId).toBe(room.id);
  });

  test("resizing a group with its handle is one undoable step", async ({ page }) => {
    await newDocument(page);
    const room = await addGroup(page, "room");
    const before = await nodeOf(page, room.id);
    const handle = page.locator(
      `[data-id="${room.id}"] .react-flow__resize-control.handle.bottom.right`,
    );
    await expect(handle).toBeVisible(); // visible because the new group is selected
    const hb = await box(handle);
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + 40, hb.y + 30, { steps: 5 });
    await page.mouse.move(hb.x + 120, hb.y + 80, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(async () => (await nodeOf(page, room.id))?.width)
      .toBeGreaterThan((before?.width ?? 0) + 80);
    const after = await nodeOf(page, room.id);
    expect(after?.height).toBeGreaterThan((before?.height ?? 0) + 40);
    expect(after?.x).toBe(before?.x);
    const undoDepth = async () => (await getState(page)).canUndo;
    expect(await undoDepth()).toBe(true);
    await page.getByTestId("toolbar-undo").click(); // one step undoes the resize...
    await expect.poll(async () => (await nodeOf(page, room.id))?.width).toBe(before?.width);
    expect(await groupById(page, room.id)).toBeDefined(); // ...and not the group itself
  });

  test("deleting a group keeps its devices where they are", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rack = await addGroup(page, "rack");
    const swNode = page.getByTestId(`device-node-${sw.id}`);
    await dragNodeOnto(page, swNode, page.getByTestId(`group-node-${rack.id}`));
    await expect.poll(async () => (await deviceById(page, sw.id))?.rack?.groupId).toBe(rack.id);

    const before = await box(swNode);
    await page.getByTestId(`group-name-${rack.id}`).click();
    await expect(page.getByTestId("inspector-group")).toBeVisible();
    await expect(page.getByTestId("group-contents")).toContainText("1 device");
    await page.getByTestId("group-delete").click();
    await expect.poll(async () => (await getDoc(page)).groups.length).toBe(0);
    const device = await deviceById(page, sw.id);
    expect(device).toBeDefined();
    expect(device?.rack).toBeUndefined();
    expect((await nodeOf(page, sw.id))?.parentRef).toBeUndefined();
    const after = await box(swNode);
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).groups.length).toBe(1);
    expect((await deviceById(page, sw.id))?.rack?.groupId).toBe(rack.id);
  });

  test("the group inspector edits name, kind and rack height; Delete removes the selected group", async ({
    page,
  }) => {
    await newDocument(page);
    const rack = await addGroup(page, "rack");
    await page.getByTestId("group-name").fill("core rack");
    await page.getByTestId("group-name").press("Enter");
    await expect.poll(async () => (await groupById(page, rack.id))?.name).toBe("core rack");
    await page.getByTestId("group-height-u").fill("12");
    await page.getByTestId("group-height-u").press("Enter");
    await expect.poll(async () => (await groupById(page, rack.id))?.heightU).toBe(12);
    await expect(page.locator(`[data-testid^="rack-slot-${rack.id}-"]`)).toHaveCount(12);
    await page.getByTestId("group-kind").click();
    await page.getByRole("option", { name: "room", exact: true }).click();
    await expect.poll(async () => (await groupById(page, rack.id))?.kind).toBe("room");
    await expect(page.getByTestId(`rack-ruler-${rack.id}`)).toHaveCount(0);
    await page.getByTestId(`group-name-${rack.id}`).click();
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await getDoc(page)).groups.length).toBe(0);
  });

  test("the device inspector places a device in a rack and warns about overlaps", async ({
    page,
  }) => {
    await newDocument(page);
    const a = await addDevice(page, SWITCH);
    const b = await addDevice(page, SWITCH);
    const rack = await addGroup(page, "rack");
    await page.getByTestId(`device-node-${a.id}`).click({ position: { x: 14, y: 14 } });
    await page.getByTestId("device-rack-group").click();
    await page.getByRole("option", { name: rack.name }).click();
    await expect.poll(async () => (await deviceById(page, a.id))?.rack?.uStart).toBe(1);
    // the inspector edit also moved the node into the rack node
    expect((await nodeOf(page, a.id))?.parentRef).toBe(rack.id);
    expect((await deviceById(page, a.id))?.groupId).toBeUndefined();
    await page.getByTestId(`device-node-${b.id}`).click({ position: { x: 14, y: 14 } });
    await page.getByTestId("device-rack-group").click();
    await page.getByRole("option", { name: rack.name }).click();
    await expect.poll(async () => (await deviceById(page, b.id))?.rack?.uStart).toBe(2);
    await page.getByTestId("device-rack-ustart").fill("1");
    await page.getByTestId("device-rack-ustart").press("Enter");
    await expect.poll(async () => (await deviceById(page, b.id))?.rack?.uStart).toBe(1);
    await expect(page.getByTestId("device-rack-hint").first()).toContainText("overlap");
    await expect.poll(async () => (await getState(page)).problemCodes).toContain("SEM105");
  });
});
