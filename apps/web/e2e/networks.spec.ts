import { expect, type Page, test } from "@playwright/test";
import {
  addDevice,
  clickNodeBody,
  connect,
  type Dev,
  getDoc,
  getState,
  newDocument,
  portId,
  SWITCH,
} from "./helpers";

const choose = async (page: Page, triggerTestId: string, option: string) => {
  await page.getByTestId(triggerTestId).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};

const commitText = async (page: Page, testId: string, value: string) => {
  const input = page.getByTestId(testId);
  await input.fill(value);
  await input.press("Enter");
};

async function openNetworks(page: Page) {
  await page.getByTestId("toolbar-networks").click();
  await expect(page.getByTestId("networks-dialog")).toBeVisible();
}

async function closeNetworks(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("networks-dialog")).toBeHidden();
}

const networkByName = async (page: Page, name: string) => {
  const net = (await getDoc(page)).networks.find((n) => n.name === name);
  if (!net) throw new Error(`no network ${name}`);
  return net;
};

/** Two switches joined by a cable on port 1, plus network "lan" (VLAN 20, 10.0.20.0/24). */
async function setup(page: Page) {
  await newDocument(page);
  const a = await addDevice(page, SWITCH);
  const b = await addDevice(page, SWITCH);
  await connect(page, a, "1", b, "1");
  await openNetworks(page);
  await page.getByTestId("network-add").click();
  await commitText(page, "network-name", "lan");
  await commitText(page, "network-vlanId", "20");
  await commitText(page, "network-ipv4Cidr", "10.0.20.0/24");
  await expect
    .poll(async () => (await getDoc(page)).networks[0])
    .toMatchObject({ name: "lan", vlanId: 20, ipv4Cidr: "10.0.20.0/24" });
  await closeNetworks(page);
  return { a, b, lan: await networkByName(page, "lan") };
}

const port = async (page: Page, dev: Dev, name: string) => {
  const d = (await getDoc(page)).devices.find((x) => x.id === dev.id);
  const p = d?.ports.find((x) => x.name === name);
  if (!p) throw new Error(`no port ${name}`);
  return p;
};

test.describe("networks, VLANs and IPAM", () => {
  test("manager: add a network, document an address with 'Next free', see utilization", async ({
    page,
  }) => {
    const { a, lan } = await setup(page);
    await expect(page.getByTestId("toolbar-networks-count")).toHaveText("1");

    await openNetworks(page);
    await expect(page.getByTestId(`network-item-${lan.id}`)).toContainText("lan");
    await expect(page.getByTestId(`network-item-${lan.id}`)).toContainText("VLAN 20");
    await page.getByTestId("ipam-next-free").click();
    await expect(page.getByTestId("ipam-new-address")).toHaveValue("10.0.20.1");
    await choose(page, "ipam-new-device", a.name);
    await choose(page, "ipam-new-port", "1");
    await page.getByTestId("ipam-add-address").click();

    await expect
      .poll(async () => (await networkByName(page, "lan")).addresses)
      .toEqual([
        { id: expect.any(String), address: "10.0.20.1", deviceId: a.id, portId: portId(a, "1") },
      ]);
    await expect(page.getByTestId("ipam-address-row")).toHaveCount(1);
    await expect(page.getByTestId("network-utilization-text")).toContainText("1 / 254");

    // The next "Next free" skips the documented address.
    await page.getByTestId("ipam-next-free").click();
    await expect(page.getByTestId("ipam-new-address")).toHaveValue("10.0.20.2");

    // An invalid address cannot be added; an outside one warns but can.
    await page.getByTestId("ipam-new-address").fill("10.0.20.999");
    await expect(page.getByTestId("ipam-add-address")).toBeDisabled();
    await page.getByTestId("ipam-new-address").fill("192.168.5.5");
    await expect(page.getByTestId("ipam-new-address")).toHaveAttribute("data-issue", "warning");
    await expect(page.getByTestId("ipam-add-address")).toBeEnabled();
    await page.getByTestId("ipam-new-address").fill("");

    // Ranges.
    await page.getByTestId("ipam-tab-ranges").click();
    await page.getByTestId("ipam-new-range-start").fill("10.0.20.100");
    await page.getByTestId("ipam-new-range-end").fill("10.0.20.199");
    await page.getByTestId("ipam-new-range-end").press("Enter");
    await expect(page.getByTestId("ipam-range-row")).toHaveCount(1);
    await expect(page.getByTestId("ipam-range-size")).toHaveText("100");
    await expect(page.getByTestId("network-utilization-text")).toContainText("101 / 254");
    await closeNetworks(page);

    // The device shows the address in its inspector.
    await clickNodeBody(page, a.id);
    await expect(page.getByTestId("device-ip-row")).toHaveAttribute("data-address", "10.0.20.1");
  });

  test("assign an address from the device inspector (prefilled next free)", async ({ page }) => {
    const { b } = await setup(page);
    await clickNodeBody(page, b.id);
    await page.getByTestId("device-ip-assign").click();
    await expect(page.getByTestId("device-ip-address")).toHaveValue("10.0.20.1");
    await page.getByTestId("device-ip-confirm").click();
    await expect
      .poll(async () => (await networkByName(page, "lan")).addresses?.[0])
      .toMatchObject({ address: "10.0.20.1", deviceId: b.id });
    await expect(page.getByTestId("device-ip-row")).toHaveCount(1);
    await page.getByTestId("device-ip-remove").click();
    await expect(page.getByTestId("device-ip-row")).toHaveCount(0);
    expect((await networkByName(page, "lan")).addresses).toBeUndefined();
  });

  test("port VLANs: per port and in bulk, cable coloring by VLAN", async ({ page }) => {
    const { a, b, lan } = await setup(page);
    const p1a = await port(page, a, "1");
    const p1b = await port(page, b, "1");
    const p2b = await port(page, b, "2");

    // One port of switch a through its popover.
    await clickNodeBody(page, a.id);
    await page.getByTestId(`port-vlan-${p1a.id}`).click();
    await choose(page, "vlan-untagged", "lan(20)");
    await page.getByTestId("vlan-apply").click();
    await expect(page.getByTestId(`port-vlan-${p1a.id}`)).toHaveText("U lan(20)");
    expect((await port(page, a, "1")).vlan).toEqual({ untaggedNetworkId: lan.id });

    // Two ports of switch b in bulk.
    await clickNodeBody(page, b.id);
    await page.getByTestId(`port-select-${p1b.id}`).check();
    await page.getByTestId(`port-select-${p2b.id}`).check();
    await page.getByTestId("ports-set-vlans").click();
    await choose(page, "vlan-untagged", "lan(20)");
    await page.getByTestId("vlan-apply").click();
    await expect
      .poll(async () => (await port(page, b, "2")).vlan)
      .toEqual({ untaggedNetworkId: lan.id });
    expect((await port(page, b, "1")).vlan).toEqual({ untaggedNetworkId: lan.id });

    // Coloring: the cable takes the network color.
    const link = (await getDoc(page)).links[0];
    if (!link) throw new Error("link missing");
    const edge = page.getByTestId(`cable-edge-${link.id}`);
    await expect(edge).not.toHaveAttribute("data-vlan", /./);
    await page.getByTestId("toggle-vlan-colors").click();
    const color = (await networkByName(page, "lan")).color;
    expect(color).toMatch(/^#[0-9a-f]{6}$/);
    await expect(edge).toHaveAttribute("data-vlan", "access");
    await expect(edge).toHaveAttribute("data-stroke", color ?? "");
    await expect(edge.locator("path.react-flow__edge-path")).toHaveCSS(
      "stroke",
      /rgb\(56, 189, 248\)/,
    );
    await expect(page.getByTestId("vlan-legend")).toContainText("lan (20)");

    // A tagged VLAN on one end makes it a trunk (neutral, dashed).
    await openNetworks(page);
    await page.getByTestId("network-add").click();
    await commitText(page, "network-name", "iot");
    await commitText(page, "network-vlanId", "30");
    await closeNetworks(page);
    const iot = await networkByName(page, "iot");
    await clickNodeBody(page, a.id);
    await page.getByTestId(`port-vlan-${p1a.id}`).click();
    await page.getByTestId(`vlan-tagged-${iot.id}`).check();
    await page.getByTestId("vlan-apply").click();
    await expect(page.getByTestId(`port-vlan-${p1a.id}`)).toHaveText("U lan(20) · T iot(30)");
    await expect(edge).toHaveAttribute("data-vlan", "trunk");
    await expect(edge.locator("path.react-flow__edge-path")).toHaveCSS("stroke-dasharray", /8/);

    await page.getByTestId("toggle-vlan-colors").click();
    await expect(edge).not.toHaveAttribute("data-vlan", /./);
    await expect(page.getByTestId("vlan-legend")).toHaveCount(0);
  });

  test("duplicate management IPs show SEM106, duplicate IPAM addresses SEM110", async ({
    page,
  }) => {
    const { a, b, lan } = await setup(page);
    for (const dev of [a, b]) {
      await clickNodeBody(page, dev.id);
      await commitText(page, "inspector-mgmtIpv4", "10.0.20.5");
    }
    await expect.poll(async () => (await getState(page)).problemCodes).toContain("SEM106");
    await expect(page.locator('[data-testid="problem-item"][data-code="SEM106"]')).toHaveCount(1);

    // Management network select.
    await clickNodeBody(page, b.id);
    await choose(page, "inspector-mgmt-network", "lan(20)");
    await expect
      .poll(async () => (await getDoc(page)).devices.find((d) => d.id === b.id)?.mgmt)
      .toEqual({ ipv4: "10.0.20.5", networkId: lan.id });

    // Two equal IPAM addresses.
    await openNetworks(page);
    for (let i = 0; i < 2; i++) {
      await page.getByTestId("ipam-new-address").fill("10.0.20.77");
      await page.getByTestId("ipam-add-address").click();
      await expect(page.getByTestId("ipam-address-row")).toHaveCount(i + 1);
    }
    await closeNetworks(page);
    await expect.poll(async () => (await getState(page)).problemCodes).toContain("SEM110");
    await expect(page.locator('[data-testid="problem-item"][data-code="SEM110"]')).toHaveCount(1);
  });

  test("a problem about a network alone opens the Networks manager", async ({ page }) => {
    const { lan } = await setup(page);
    await openNetworks(page);
    await page.getByTestId("ipam-new-address").fill("192.168.5.5");
    await page.getByTestId("ipam-add-address").click();
    await expect(page.getByTestId("ipam-address-row")).toHaveCount(1);
    await closeNetworks(page);

    const item = page.locator('[data-testid="problem-item"][data-code="SEM109"]');
    await expect(item).toHaveCount(1);
    await item.click();
    await expect(page.getByTestId("networks-dialog")).toBeVisible();
    await expect(page.getByTestId(`network-item-${lan.id}`)).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("deleting a network clears its references, undo restores them", async ({ page }) => {
    const { a, b, lan } = await setup(page);
    const p1a = await port(page, a, "1");
    await clickNodeBody(page, a.id);
    await page.getByTestId(`port-vlan-${p1a.id}`).click();
    await choose(page, "vlan-untagged", "lan(20)");
    await page.getByTestId("vlan-apply").click();
    await clickNodeBody(page, b.id);
    await choose(page, "inspector-mgmt-network", "lan(20)");
    await expect
      .poll(async () => (await getDoc(page)).devices.find((d) => d.id === b.id)?.mgmt?.networkId)
      .toBe(lan.id);

    await openNetworks(page);
    await page.getByTestId("network-delete").click();
    const refs = page.getByTestId("network-delete-refs");
    await expect(refs).toContainText("1 port(s) with this untagged VLAN");
    await expect(refs).toContainText("1 device(s) using it as management network");
    await page.getByTestId("network-delete-confirm").click();
    await expect.poll(async () => (await getDoc(page)).networks).toHaveLength(0);
    expect((await port(page, a, "1")).vlan).toBeUndefined();
    expect((await getDoc(page)).devices.find((d) => d.id === b.id)?.mgmt).toBeUndefined();
    await closeNetworks(page);
    await expect(page.getByTestId("toolbar-networks-count")).toHaveText("0");

    await page.getByTestId("toolbar-undo").click();
    await expect.poll(async () => (await getDoc(page)).networks).toHaveLength(1);
    expect((await port(page, a, "1")).vlan).toEqual({ untaggedNetworkId: lan.id });
    expect((await getDoc(page)).devices.find((d) => d.id === b.id)?.mgmt?.networkId).toBe(lan.id);
  });

  test("search finds networks and addresses", async ({ page }) => {
    const { a } = await setup(page);
    await openNetworks(page);
    await page.getByTestId("ipam-new-address").fill("10.0.20.9");
    await page.getByTestId("ipam-add-address").click();
    await expect(page.getByTestId("ipam-address-row")).toHaveCount(1);
    await closeNetworks(page);

    await page.getByTestId("search-input").fill("vlan 20");
    const hit = page.getByTestId("search-hit").first();
    await expect(hit).toHaveAttribute("data-hit-kind", "network");
    await page.getByTestId("search-input").press("Enter");
    await expect(page.getByTestId("networks-dialog")).toBeVisible();
    await closeNetworks(page);

    // An address that is not assigned to a device opens the manager as well.
    await page.getByTestId("search-input").fill("10.0.20.9");
    await expect(page.getByTestId("search-hit").first()).toHaveAttribute(
      "data-hit-kind",
      "address",
    );
    await page.getByTestId("search-input").press("Enter");
    await expect(page.getByTestId("networks-dialog")).toBeVisible();
    await closeNetworks(page);

    // A device name selects the device.
    await page.getByTestId("search-input").fill(a.name);
    await page.getByTestId("search-input").press("Enter");
    await expect.poll(async () => (await getState(page)).selection.deviceIds).toEqual([a.id]);
  });
});
