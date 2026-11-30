import { expect, test } from "@playwright/test";
import { box, getDoc, getState } from "./helpers";

test.use({ viewport: { width: 1600, height: 1000 } });

const rootNodes = async (page: Parameters<typeof getDoc>[0]) => {
  const doc = await getDoc(page);
  const view = doc.views[0];
  const groups = new Set(doc.groups.map((g) => g.id));
  return (view?.nodes ?? [])
    .filter((n) => !n.parentRef)
    .map((n) => ({ ref: n.ref, x: n.x, y: n.y, group: groups.has(n.ref) }));
};

test.describe("arrange", () => {
  test("lays out the homelab root nodes without overlap and undo restores the old positions", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByTestId("open-example-homelab").click();
    await expect(page).toHaveURL(/\/edit\/example-homelab$/);
    await expect(page.getByTestId("canvas")).toBeVisible();
    const arrange = page.getByTestId("toolbar-arrange");
    await expect(arrange).toBeEnabled();

    const before = await rootNodes(page);
    expect(before.length).toBeGreaterThan(2);

    await arrange.click();
    // positions are written (one history entry)
    await expect
      .poll(async () => {
        const after = await rootNodes(page);
        return after.some((n) => {
          const old = before.find((b) => b.ref === n.ref);
          return old && (old.x !== n.x || old.y !== n.y);
        });
      })
      .toBe(true);
    await expect(arrange).toBeEnabled();

    const after = await rootNodes(page);
    expect(after.map((n) => n.ref).sort()).toEqual(before.map((n) => n.ref).sort());
    for (const n of after) {
      expect(n.x % 8).toBe(0);
      expect(n.y % 8).toBe(0);
    }

    // everything fits the view after arranging; no two root boxes overlap
    const testId = (n: { ref: string; group: boolean }) =>
      `${n.group ? "group" : "device"}-node-${n.ref}`;
    await page.waitForTimeout(300);
    const boxes = [];
    for (const n of after) boxes.push({ ref: n.ref, ...(await box(page.getByTestId(testId(n)))) });
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (!a || !b) continue;
        const overlap =
          a.x < b.x + b.width - 1 &&
          b.x < a.x + a.width - 1 &&
          a.y < b.y + b.height - 1 &&
          b.y < a.y + a.height - 1;
        expect(overlap, `${a.ref} overlaps ${b.ref}`).toBe(false);
      }
    }

    // one undo entry: Ctrl+Z restores exactly
    await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => await rootNodes(page)).toEqual(before);
    expect((await getState(page)).canRedo).toBe(true);
  });

  test("is disabled with fewer than two root nodes", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("new-document").click();
    await expect(page.getByTestId("canvas")).toBeVisible();
    await expect(page.getByTestId("toolbar-arrange")).toBeDisabled();
  });
});
