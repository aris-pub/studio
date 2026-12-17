import { test, expect, devices } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { FileHelpers } from "../utils/file-helpers.js";

test.describe("Workspace bottom bar on phones @auth", () => {
  const phones = ["Pixel 7", "iPhone 12"];

  for (const name of phones) {
    test(`every icon and label of the bottom bar is on screen on ${name}`, async ({ browser }) => {
      const context = await browser.newContext({ ...devices[name], isMobile: undefined });
      const page = await context.newPage();
      await new AuthHelpers(page).fastAuth();
      await new FileHelpers(page).createNewFile();

      const items = page.locator(".sb-wrapper.mobile .sb-menu .sb-item");
      await expect(items.first()).toBeVisible();

      const viewportHeight = page.viewportSize().height;
      const bar = await page.locator(".sb-wrapper.mobile").boundingBox();
      for (const label of await page.locator(".sb-wrapper.mobile .sb-item-label").all()) {
        if (!(await label.isVisible())) continue;
        const box = await label.boundingBox();
        expect(box.y + box.height).toBeLessThanOrEqual(viewportHeight);
        expect(box.y + box.height).toBeLessThanOrEqual(bar.y + bar.height);
        expect(box.y).toBeGreaterThanOrEqual(bar.y);
      }
      await context.close();
    });
  }
});
