import { test, expect } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { createTestFile, deleteTestFile } from "../yjs-helpers.js";

// RSM jumps inside a paper by URL hash, and its Back pill calls history.back().
// The browser restores the scroll position of the window on Back, but in Studio
// the preview scrolls inside .inner.right, so Studio restores that position.

const filler = (from, to) =>
  Array.from({ length: to - from }, (_, i) => `Filler paragraph ${from + i} of the paper.`).join(
    "\n\n"
  );

const SOURCE = `# Back Scroll Test

${filler(1, 16)}

The result is :ref:far::, and it is far below.

${filler(16, 61)}

:theorem: {:label: far}
  Every statement is far away. ::

${filler(61, 101)}
`;

const REFERENCE = '[data-testid="manuscript-viewer"] a.reference[href="#far"]';

const scrollTop = (page) => page.locator(".inner.right").evaluate((el) => el.scrollTop);

test.describe("Back returns the preview to its scroll position @auth", () => {
  let token;
  let fileId;
  let before;
  let landing;

  test.beforeEach(async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await new AuthHelpers(page).fastAuth();
    token = await page.evaluate(() => localStorage.getItem("accessToken"));
    const user = await page.evaluate(() => JSON.parse(localStorage.getItem("user")));
    fileId = await createTestFile(request, token, user.id, SOURCE);

    await page.goto(`/file/${fileId}`);
    await page.waitForSelector(REFERENCE);
    await page.waitForSelector(".rsm-back-pill", { state: "attached" });

    await page.locator(REFERENCE).evaluate((el) => el.scrollIntoView({ block: "center" }));
    before = await scrollTop(page);
    expect(before).toBeGreaterThan(0);

    await page.click(REFERENCE);
    await expect(page).toHaveURL(/#far$/);
    await expect(page.locator(".rsm-back-pill.is-visible")).toBeVisible();
    landing = await scrollTop(page);
    expect(landing).toBeGreaterThan(before + 500);
  });

  test.afterEach(async ({ request }) => {
    if (fileId) await deleteTestFile(request, token, fileId);
  });

  test("RSM's Back pill", async ({ page }) => {
    await page.click(".rsm-back-pill");
    await expect(page).not.toHaveURL(/#/);
    await expect.poll(() => scrollTop(page)).toBe(before);
  });

  test("the browser's Back and Forward buttons", async ({ page }) => {
    await page.goBack({ waitUntil: "commit" });
    await expect(page).not.toHaveURL(/#/);
    await expect.poll(() => scrollTop(page)).toBe(before);

    await page.goForward({ waitUntil: "commit" });
    await expect(page).toHaveURL(/#far$/);
    await expect.poll(() => scrollTop(page)).toBe(landing);
  });
});
