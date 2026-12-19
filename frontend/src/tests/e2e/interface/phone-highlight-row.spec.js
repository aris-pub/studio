import { test, expect, devices } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { getBackendURL } from "../utils/test-config.js";

// On a phone, RSM opens its highlight row in its own bottom bar, which Studio
// hides because Studio has its own bar. While the row is open, RSM's bar is
// drawn in place of Studio's bar, so the row takes the place of Studio's
// buttons.

const source = `# Phone highlights

## Intro

Let the graph have an adjacency matrix and a degree matrix, and call two graphs similar.
`;

const viewer = '[data-testid="manuscript-viewer"]';

test.describe("RSM's highlight row on Studio's phone layout @auth", () => {
  // Pixel 7 without defaultBrowserType, which test.use cannot set in a group.
  const { defaultBrowserType: _browser, ...phone } = devices["Pixel 7"];
  test.use(phone);

  let baseURL;
  let accessToken;
  let fileId;

  test.beforeEach(async ({ page }) => {
    baseURL = getBackendURL();
    await new AuthHelpers(page).ensureLoggedIn();
    accessToken = await page.evaluate(() => localStorage.getItem("accessToken"));
    const userId = await page.evaluate(() => JSON.parse(localStorage.getItem("user")).id);
    const response = await page.request.post(`${baseURL}/files`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { title: "Phone highlights", owner_id: userId, source },
    });
    expect(response.ok()).toBe(true);
    fileId = (await response.json()).id;
    // Highlights exist only in read-only files.
    const readOnly = await page.request.put(`${baseURL}/files/${fileId}/read-only`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { read_only: true },
    });
    expect(readOnly.ok()).toBe(true);
    await page.goto(`/file/${fileId}`);
    await page.waitForSelector(`${viewer} .manuscript p`);
    await expect(page.locator("html")).toHaveClass(/rail-ready/);
  });

  test.afterEach(async ({ request }) => {
    await request
      .delete(`${baseURL}/files/${fileId}`, { headers: { Authorization: `Bearer ${accessToken}` } })
      .catch(() => {});
  });

  const select = (page, text) =>
    page.evaluate(
      ({ viewer, text }) => {
        const p = [...document.querySelectorAll(`${viewer} .manuscript p`)].find((el) =>
          el.textContent.includes(text)
        );
        const node = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode();
        const start = node.textContent.indexOf(text);
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + text.length);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      },
      { viewer, text }
    );

  test("the row shows in place of Studio's bar, and a color makes a highlight", async ({
    page,
  }) => {
    const studioBar = page.locator(".sb-wrapper.mobile");
    await expect(studioBar).toBeVisible();

    await select(page, "adjacency matrix");
    const row = page.locator(".rsm-hl-row");
    await expect(row).toBeVisible();
    await expect(studioBar).toBeHidden();

    const rowBox = await row.boundingBox();
    const barBox = await studioBar.boundingBox();
    expect(Math.round(rowBox.y + rowBox.height)).toBe(Math.round(barBox.y + barBox.height));
    expect(Math.round(rowBox.width)).toBe(Math.round(barBox.width));

    await row.locator('.rsm-hl-swatch[data-color="green"]').tap();
    await expect(
      page.locator(`${viewer} mark`).filter({ hasText: "adjacency matrix" })
    ).toHaveCount(1);
    await expect(row).toBeHidden();
    await expect(studioBar).toBeVisible();
  });
});
