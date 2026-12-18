import { test, expect } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { FileHelpers } from "../utils/file-helpers.js";

// With the source editor open the preview is narrower than 768px, so RSM shows
// its phone layout. Its bottom bar is the bottom edge of the rounded preview
// card, and a view opens as a sheet above the bar, inside the card.

const box = (page, selector) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });

test.describe("RSM's bar inside the preview card @auth", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await new AuthHelpers(page).fastAuth();
    await new FileHelpers(page).createNewFile();
    await page.waitForSelector('[data-testid="manuscript-viewer"] .manuscript p');
    if (!(await page.locator('[data-testid="workspace-editor"]').isVisible())) {
      await page.click('[data-testid="workspace-sidebar"] .sb-item:has-text("source") button');
    }
    await page.waitForSelector('[data-testid="workspace-editor"]');
    await page.waitForFunction(() => document.documentElement.classList.contains("rail-phone"));
  });

  test("the bar is the bottom edge of the card", async ({ page }) => {
    const card = await box(page, ".rsm-manuscript");
    const frame = await box(page, ".preview-frame");
    const bar = await box(page, ".rail-strip");
    expect(Math.abs(bar.left - card.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(bar.right - card.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(bar.bottom - (frame.bottom - 16))).toBeLessThanOrEqual(1);
    const radius = (s) =>
      page
        .locator(s)
        .first()
        .evaluate((el) => getComputedStyle(el).borderBottomLeftRadius);
    expect(await radius(".rail-strip")).toBe(await radius(".rsm-manuscript"));
  });

  test("the bar stays put when the preview scrolls", async ({ page }) => {
    // A new file is too short to scroll, so make the column taller first.
    await page.locator(".middle-column").evaluate((el) => (el.style.paddingBottom = "3000px"));
    const before = await box(page, ".rail-strip");
    const scrolled = await page
      .locator(".inner.right")
      .evaluate((el) => ((el.scrollTop = 400), el.scrollTop));
    expect(scrolled).toBe(400);
    const after = await box(page, ".rail-strip");
    expect(after).toEqual(before);
  });

  test("a view opens as a sheet above the bar, inside the card", async ({ page }) => {
    await page.click('.rail-strip-btn[data-view="reading"]');
    await expect(page.locator(".proof-rail.open")).toBeVisible();
    const card = await box(page, ".rsm-manuscript");
    const bar = await box(page, ".rail-strip");
    const sheet = await box(page, ".proof-rail.open");
    expect(sheet.bottom).toBeLessThanOrEqual(bar.top + 1);
    expect(sheet.left).toBeGreaterThanOrEqual(card.left);
    expect(sheet.right).toBeLessThanOrEqual(card.right);
  });
});

test.describe("RSM's bar on a phone @auth", () => {
  test("the bar spans the preview, right above Studio's bar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await new AuthHelpers(page).fastAuth();
    await new FileHelpers(page).createNewFile();
    await page.setViewportSize({ width: 412, height: 915 });
    await page.reload();
    await page.waitForSelector('[data-testid="manuscript-viewer"] .manuscript p');
    await page.waitForSelector(".sb-wrapper.mobile");
    await page.waitForFunction(() => document.documentElement.classList.contains("rail-phone"));
    const frame = await box(page, ".preview-frame");
    const bar = await box(page, ".rail-strip");
    const studioBar = await box(page, ".sb-wrapper.mobile");
    expect(Math.abs(bar.left - frame.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(bar.right - frame.right)).toBeLessThanOrEqual(1);
    expect(bar.bottom).toBeLessThanOrEqual(studioBar.top + 1);
  });
});
