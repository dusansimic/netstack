import { expect, type Page, test } from "@playwright/test";
import {
  addDevice,
  confirmPlaceDialog,
  connect,
  type Dev,
  getDoc,
  getState,
  needsPlaceDialog,
  newDocument,
  ROUTER,
  SWITCH,
} from "./helpers";

const HYPERVISOR = "generic/hypervisor";
const VM = "generic/vm";
const CONTAINER = "generic/container";
const PC = "generic/pc";

async function dropOnto(
  page: Page,
  templateId: string,
  targetTestId: string,
  x: number,
  y: number,
) {
  const target = page.getByTestId(targetTestId);
  await page.getByTestId(`palette-item-${templateId}`).dragTo(target, {
    targetPosition: { x, y },
  });
  if (needsPlaceDialog(templateId)) await confirmPlaceDialog(page);
}

const deviceNamed = async (page: Page, name: string): Promise<Dev> => {
  const device = (await getDoc(page)).devices.find((d) => d.name === name);
  if (!device) throw new Error(`no device ${name}`);
  return device;
};

test.describe("drop onto hosts and groups", () => {
  test("a VM dropped on a hypervisor becomes its guest (hostId + parentRef, relative coordinates)", async ({
    page,
  }) => {
    await newDocument(page);
    const hv = await addDevice(page, HYPERVISOR);
    await dropOnto(page, VM, `device-node-${hv.id}`, 100, 60);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);

    const doc = await getDoc(page);
    const vm = doc.devices.find((d) => d.category === "vm");
    expect(vm).toMatchObject({ hostId: hv.id, virtual: true });
    const node = doc.views[0]?.nodes.find((n) => n.ref === vm?.id);
    const host = doc.views[0]?.nodes.find((n) => n.ref === hv.id);
    expect(node).toMatchObject({ parentRef: hv.id, display: "compact" });
    // coordinates are relative to the host and inside it; the host grew to contain the guest
    expect(node?.x).toBeGreaterThanOrEqual(0);
    expect(node?.x).toBeLessThan(400);
    expect(host?.width).toBeGreaterThan(node?.x ?? 0);
    expect(host?.height).toBeGreaterThan(node?.y ?? 0);

    const hostBox = await page.getByTestId(`device-node-${hv.id}`).boundingBox();
    const vmBox = await page.getByTestId(`device-node-${vm?.id}`).boundingBox();
    if (!hostBox || !vmBox) throw new Error("no boxes");
    expect(vmBox.x).toBeGreaterThanOrEqual(hostBox.x);
    expect(vmBox.y).toBeGreaterThanOrEqual(hostBox.y);
    expect(vmBox.x + vmBox.width).toBeLessThanOrEqual(hostBox.x + hostBox.width + 1);
    expect(vmBox.y + vmBox.height).toBeLessThanOrEqual(hostBox.y + hostBox.height + 1);
    await expect(page.getByTestId("inspector-device")).toContainText("hosted on hypervisor-1");

    // one undo removes the guest and the host stays
    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(1);
  });

  test("containers can be hosted too, next to an existing guest", async ({ page }) => {
    await newDocument(page);
    const hv = await addDevice(page, HYPERVISOR);
    await dropOnto(page, VM, `device-node-${hv.id}`, 60, 60);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(2);
    // drop on the host's header: the guest area below may be covered by the first guest
    const box = await page.getByTestId(`device-node-${hv.id}`).boundingBox();
    if (!box) throw new Error("no host box");
    await dropOnto(page, CONTAINER, `device-node-${hv.id}`, box.width - 30, 10);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(3);
    const doc = await getDoc(page);
    const guests = doc.devices.filter((d) => d.hostId === hv.id);
    expect(guests.map((g) => g.category).sort()).toEqual(["container", "vm"]);
    for (const g of guests) {
      expect(doc.views[0]?.nodes.find((n) => n.ref === g.id)?.parentRef).toBe(hv.id);
      await expect(page.getByTestId(`device-node-${g.id}`)).toBeVisible();
    }
  });

  test("a VM dropped on a switch, or a PC dropped on a hypervisor, is not hosted", async ({
    page,
  }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const hv = await addDevice(page, HYPERVISOR);
    await dropOnto(page, VM, `device-node-${sw.id}`, 60, 40);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(3);
    await dropOnto(page, PC, `device-node-${hv.id}`, 60, 40);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(4);
    const doc = await getDoc(page);
    for (const name of ["vm-1", "pc-1"]) {
      const d = await deviceNamed(page, name);
      expect(d.hostId).toBeUndefined();
      expect(doc.views[0]?.nodes.find((n) => n.ref === d.id)?.parentRef).toBeUndefined();
    }
  });

  test("dropping onto a rack group mounts the device in it (rack placement, child node)", async ({
    page,
  }) => {
    await page.goto("/edit/example-homelab");
    await expect(page.getByTestId("group-node-rack-a")).toBeVisible();
    const before = (await getDoc(page)).devices.length;
    const box = await page.getByTestId("group-node-rack-a").boundingBox();
    if (!box) throw new Error("no group box");
    await dropOnto(page, PC, "group-node-rack-a", box.width - 40, 60);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(before + 1);
    const doc = await getDoc(page);
    const pc = doc.devices.at(-1);
    expect(pc).toMatchObject({
      category: "pc",
      rack: { groupId: "rack-a", uStart: 8, uHeight: 1, face: "front" },
    });
    expect(pc?.groupId).toBeUndefined();
    const node = doc.views[0]?.nodes.find((n) => n.ref === pc?.id);
    expect(node?.parentRef).toBe("rack-a");
    const group = doc.views[0]?.nodes.find((n) => n.ref === "rack-a");
    expect(node?.x).toBeGreaterThan(group?.width ? group.width - 200 : 0); // relative to the group
    expect(node?.y).toBeLessThan(group?.height ?? 0);
    await expect(page.getByTestId(`device-node-${pc?.id}`)).toBeVisible();
    // the document stays free of errors
    await expect(page.getByTestId("problem-status")).not.toHaveAttribute("data-status", "error");
  });

  test("a VM dropped on the example hypervisor inside the rack is hosted by it", async ({
    page,
  }) => {
    await page.goto("/edit/example-homelab");
    await expect(page.getByTestId("device-node-pve01")).toBeVisible();
    const before = (await getDoc(page)).devices.length;
    // the lower right of the host, below the existing guests (the canvas is zoomed to fit)
    const box = await page.getByTestId("device-node-pve01").boundingBox();
    if (!box) throw new Error("no host box");
    await dropOnto(page, VM, "device-node-pve01", box.width * 0.9, box.height * 0.92);
    await expect.poll(async () => (await getDoc(page)).devices.length).toBe(before + 1);
    const doc = await getDoc(page);
    const vm = doc.devices.at(-1);
    expect(vm).toMatchObject({ category: "vm", hostId: "pve01" });
    expect(doc.views[0]?.nodes.find((n) => n.ref === vm?.id)?.parentRef).toBe("pve01");
    await expect(page.getByTestId(`device-node-${vm?.id}`)).toBeVisible();
  });
});

test.describe("canvas stacking", () => {
  test("cables run behind device nodes and never intercept clicks on them", async ({ page }) => {
    await newDocument(page);
    const sw = await addDevice(page, SWITCH);
    const rt = await addDevice(page, ROUTER);
    await connect(page, rt, "LAN1", sw, "1");
    await connect(page, rt, "LAN2", sw, "2");
    const sampleInterception = () =>
      page.evaluate(() => {
        const nodes = [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map((n) =>
          n.getBoundingClientRect(),
        );
        let samples = 0;
        let bad = 0;
        for (const path of document.querySelectorAll<SVGPathElement>(
          ".react-flow__edge-interaction",
        )) {
          const m = path.getScreenCTM();
          if (!m) continue;
          const len = path.getTotalLength();
          for (let t = 0; t <= len; t += 4) {
            const p = path.getPointAtLength(t);
            const x = m.a * p.x + m.c * p.y + m.e;
            const y = m.b * p.x + m.d * p.y + m.f;
            if (
              !nodes.some(
                (r) => x > r.left + 1 && x < r.right - 1 && y > r.top + 1 && y < r.bottom - 1,
              )
            )
              continue;
            samples++;
            if (document.elementFromPoint(x, y)?.closest(".react-flow__edge")) bad++;
          }
        }
        return { samples, bad };
      });

    await page.keyboard.press("Escape");
    const idle = await sampleInterception();
    expect(idle.samples).toBeGreaterThan(0); // the cables do pass behind the nodes
    expect(idle.bad).toBe(0);
    // also while everything (nodes and cables) is selected
    await page.keyboard.press("ControlOrMeta+a");
    await expect.poll(async () => (await getState(page)).selection.linkIds.length).toBe(2);
    const selected = await sampleInterception();
    expect(selected.samples).toBeGreaterThan(0);
    expect(selected.bad).toBe(0);
  });
});
