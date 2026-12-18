import { test, expect } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { FileHelpers } from "../utils/file-helpers.js";

// With the source editor closed and no comments, the preview has no card. RSM's
// own desktop layout covers the whole preview: its strip sits at the left of
// the preview, and a view opens as RSM's panel inside the preview.

const box = (page, selector) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });

test.describe("RSM's sidebar with the editor closed @auth", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await new AuthHelpers(page).fastAuth();
    await new FileHelpers(page).createNewFile();
    await page.waitForSelector('[data-testid="manuscript-viewer"] .manuscript p');
    if (await page.locator('[data-testid="workspace-editor"]').isVisible()) {
      await page.click('[data-testid="workspace-sidebar"] .sb-item:has-text("source") button');
    }
    await expect(page.locator('[data-testid="workspace-editor"]')).toHaveCount(0);
    await expect(page.locator(".preview-frame.full-page")).toBeVisible();
  });

  test("the paper has no card", async ({ page }) => {
    const look = await page.locator(".rsm-manuscript").evaluate((el) => {
      const s = getComputedStyle(el);
      return { border: s.borderTopWidth, shadow: s.boxShadow };
    });
    expect(look).toEqual({ border: "0px", shadow: "none" });
  });

  test("RSM's strip sits at the left of the preview, left of the text", async ({ page }) => {
    await expect(page.locator("html")).not.toHaveClass(/rail-phone/);
    await expect(page.locator(".rail-strip")).toBeVisible();
    const frame = await box(page, ".preview-frame");
    const strip = await box(page, ".rail-strip");
    const text = await box(page, '[data-testid="manuscript-viewer"] .manuscript p');
    expect(strip.left).toBeGreaterThanOrEqual(frame.left);
    expect(strip.right).toBeLessThan(text.left);
  });

  test("a view opens as RSM's panel inside the preview", async ({ page }) => {
    await page.click('.rail-strip-btn[data-view="reading"]');
    await expect(page.locator("#rsm-sidebar.open")).toBeVisible();
    const frame = await box(page, ".preview-frame");
    const panel = await box(page, "#rsm-sidebar");
    expect(panel.left).toBeGreaterThanOrEqual(frame.left);
    expect(panel.right).toBeLessThanOrEqual(frame.right);
    expect(panel.top).toBeGreaterThanOrEqual(frame.top);
  });
});
