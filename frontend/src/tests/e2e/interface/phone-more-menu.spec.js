import { test, expect } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { FileHelpers } from "../utils/file-helpers.js";

// On a phone, the bottom bar's "more" button opens a list of the drawers just
// above the bar, and each item opens its drawer as a sheet above the bar.

const MORE = '[data-testid="mobile-menu-button"]';
const box = (page, selector) =>
  page.locator(selector).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height };
  });

test.describe("Phone: the more menu and its drawers @auth", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await new AuthHelpers(page).fastAuth();
    await new FileHelpers(page).createNewFile();
    await page.setViewportSize({ width: 412, height: 915 });
    await page.reload();
    await page.waitForSelector('[data-testid="manuscript-viewer"] .manuscript p');
    await page.waitForSelector(".sb-wrapper.mobile");
  });

  test('the bar has a "more" button that opens a list above the bar', async ({ page }) => {
    await expect(page.locator(`${MORE} .sb-item-label`)).toHaveText("more");
    await page.click(`${MORE} button`);
    const list = page.locator(".context-menu");
    await expect(list).toBeVisible();
    // RSM's views from the paper's own bar come first. A new file has no
    // sections or proofs, so only Pinned and Copy link apply. Reading is left
    // out, because settings shows the same choices.
    await expect(list.locator(".item")).toHaveText([
      "Pinned",
      "Copy link",
      "versions",
      "settings",
      "share",
      "file",
    ]);

    const bar = await box(page, ".sb-wrapper.mobile");
    const sheet = await box(page, ".context-menu");
    expect(sheet.bottom).toBeLessThanOrEqual(bar.top);
    expect(sheet.left).toBeLessThanOrEqual(16);
    expect(sheet.right).toBeGreaterThanOrEqual(412 - 16);
    for (const height of await list
      .locator(".item")
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
      expect(height).toBeGreaterThanOrEqual(48);
    }
  });

  test("RSM's own bar is hidden, so the screen has one bar", async ({ page }) => {
    await expect(page.locator(".rail-strip")).toBeHidden();
  });

  test("an RSM view opens as RSM's sheet above Studio's bar", async ({ page }) => {
    await page.click(`${MORE} button`);
    await page.locator(".context-menu .item", { hasText: "Pinned" }).click();
    await expect(page.locator(".context-menu")).toHaveCount(0);
    await expect(page.locator("#rsm-sidebar.open")).toBeVisible();
    const bar = await box(page, ".sb-wrapper.mobile");
    const sheet = await box(page, "#rsm-sidebar");
    expect(Math.abs(sheet.bottom - (bar.top - 8))).toBeLessThanOrEqual(1);
    expect(Math.abs(sheet.left - 8)).toBeLessThanOrEqual(1);
    expect(Math.abs(sheet.right - (412 - 8))).toBeLessThanOrEqual(1);
  });

  test('while an RSM view is open, "more" is pressed and a tap on it closes the view', async ({
    page,
  }) => {
    await page.click(`${MORE} button`);
    await page.locator(".context-menu .item", { hasText: "Pinned" }).click();
    await expect(page.locator("#rsm-sidebar.open")).toBeVisible();
    await expect(page.locator(`${MORE} button`)).toHaveAttribute("aria-pressed", "true");
    await page.click(`${MORE} button`);
    await expect(page.locator("#rsm-sidebar.open")).toHaveCount(0);
    await expect(page.locator(".context-menu")).toHaveCount(0);
    await expect(page.locator(`${MORE} button`)).toHaveAttribute("aria-pressed", "false");
  });

  for (const [label, heading] of [
    ["versions", "Versions"],
    ["settings", "Document Display"],
    ["share", "Share"],
    ["file", "File"],
  ]) {
    test(`${label} opens its drawer as a sheet above the bar`, async ({ page }) => {
      await page.click(`${MORE} button`);
      await page.locator(".context-menu .item", { hasText: label }).click();
      await expect(page.locator(".context-menu")).toHaveCount(0);

      const drawer = page.locator(".drawer.active");
      await expect(drawer.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await expect(page.locator(`${MORE} button`)).toHaveAttribute("aria-pressed", "true");

      // The sheet slides up for 0.3s; measure it once it has stopped.
      const bar = await box(page, ".sb-wrapper.mobile");
      await expect
        .poll(async () => (await box(page, ".drawer.active")).bottom)
        .toBeLessThanOrEqual(bar.top);
      const sheet = await box(page, ".drawer.active");
      expect(sheet.top).toBeGreaterThanOrEqual(0);
      expect(sheet.right - sheet.left).toBeGreaterThanOrEqual(412 - 32);
      expect(sheet.height).toBeLessThanOrEqual(915 * 0.62 + 1);

      await page.click(`${MORE} button`);
      await expect(page.locator(".drawer.active")).toHaveCount(0);
    });
  }

  test("settings uses RSM's phone layout for Reading", async ({ page }) => {
    await page.click(`${MORE} button`);
    await page.locator(".context-menu .item", { hasText: "settings" }).click();
    await page.waitForSelector(".drawer.active .rail-reading .reading-row");

    await expect(page.locator('.drawer .reading-row[data-control="measure"]')).toBeHidden();
    const tile = page.locator('.drawer .reading-row[data-control="size"] .reading-opt').first();
    expect((await tile.boundingBox()).width).toBeCloseTo(44, 0);

    // Each label sits beside its tiles.
    const row = page.locator('.drawer .reading-row[data-control="size"]');
    const label = await row.locator(".reading-label").boundingBox();
    const first = await tile.boundingBox();
    expect(label.x + label.width).toBeLessThanOrEqual(first.x);
    expect(Math.abs(label.y + label.height / 2 - (first.y + first.height / 2))).toBeLessThan(8);

    // A tile in the sheet still changes the page.
    await page.locator('.drawer .reading-opt[data-value="dark"]').click();
    await expect(page.locator("html")).toHaveClass(/dark-theme/);
  });
});
