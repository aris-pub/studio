import { test, expect } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { getBackendURL } from "../utils/test-config.js";

// The file list gives every file an HTML with no sidebar, for the home minimap.
// A paper opened from the list must still get RSM's full setup, the same as a
// paper loaded by its URL: the sidebar works, the author block is closed, and
// the paper is not hidden again once it is in the page.

const source = (title) => `# ${title}

:author: {
  :name: Ada Lovelace
  :affiliation: University of London
  :email: ada@example.com
} ::

:author: {
  :name: Emmy Noether
  :affiliation: University of Göttingen
  :email: emmy@example.com
} ::

## Introduction

A first paragraph, with some math $x^2 + y^2 = z^2$.

## Results

A second paragraph.
`;

const viewer = '[data-testid="manuscript-viewer"]';

test.describe("RSM's setup when a paper is opened from the file list @auth @desktop-only", () => {
  let baseURL;
  let accessToken;
  let userId;
  let fileIds;

  const createFile = async (request, title) => {
    const response = await request.post(`${baseURL}/files`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { title, owner_id: userId, source: source(title) },
    });
    expect(response.ok()).toBe(true);
    const id = (await response.json()).id;
    fileIds.push(id);
    return id;
  };

  // RSM hides the page below the abstract while it loads (html.rsm-loading).
  // Counts, from now on, how often that starts when the paper is already in
  // the page, which the reader sees as a paper that goes away and comes back.
  const countLateHides = (page) =>
    page.evaluate((viewer) => {
      const root = document.documentElement;
      window.__lateHides = 0;
      let hidden = root.classList.contains("rsm-loading");
      new MutationObserver(() => {
        const now = root.classList.contains("rsm-loading");
        if (now && !hidden && document.querySelector(`${viewer} .manuscript`)) {
          window.__lateHides += 1;
        }
        hidden = now;
      }).observe(root, { attributes: true, attributeFilter: ["class"] });
    }, viewer);

  const openFromList = async (page, id) => {
    await page.evaluate(() => (window.__samePage = true));
    await page.click(`[data-testid="file-item-${id}"] .title-cell`);
    await page.waitForURL(`/file/${id}`);
    await page.waitForSelector(`${viewer} .manuscript p`);
    // The paper was opened by the router, with no page load.
    expect(await page.evaluate(() => window.__samePage)).toBe(true);
  };

  const expectFullSetup = async (page) => {
    await expect(page.locator("html")).toHaveClass(/rail-ready/);
    await expect(page.locator("html")).not.toHaveClass(/rsm-loading|rsm-revealing/);
    await expect(page.locator(`${viewer} .rail-strip`)).toBeVisible();
    await expect(page.locator(`${viewer} .proof-rail`)).toHaveClass(/active/);
    await expect(page.locator(`${viewer} .author-block`)).toHaveAttribute("data-authors", "closed");
    await expect(page.locator(`${viewer} .author-details`)).toBeHidden();
    await page.click(`${viewer} .rail-strip-btn[data-view="contents"]`);
    await expect(page.locator(`${viewer} .proof-rail.open`)).toBeVisible();
  };

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    baseURL = getBackendURL();
    fileIds = [];
    await new AuthHelpers(page).ensureLoggedIn();
    accessToken = await page.evaluate(() => localStorage.getItem("accessToken"));
    userId = await page.evaluate(() => JSON.parse(localStorage.getItem("user")).id);
    await page.evaluate(() => localStorage.setItem("ws-panel-editor", "false"));
  });

  test.afterEach(async ({ request }) => {
    for (const id of fileIds) {
      await request
        .delete(`${baseURL}/files/${id}`, { headers: { Authorization: `Bearer ${accessToken}` } })
        .catch(() => {});
    }
  });

  test("a paper opened from the file list is set up in full", async ({ page, request }) => {
    const id = await createFile(request, "Opened from the list");
    await page.goto("/");
    await page.waitForSelector(`[data-testid="file-item-${id}"]`);

    await openFromList(page, id);

    await expectFullSetup(page);
  });

  test("a second paper opened in the same page is set up in full", async ({ page, request }) => {
    const first = await createFile(request, "First paper");
    const second = await createFile(request, "Second paper");
    await page.goto("/");
    await page.waitForSelector(`[data-testid="file-item-${second}"]`);

    await openFromList(page, first);
    await expect(page.locator("html")).not.toHaveClass(/rsm-loading|rsm-revealing/);
    await page.goBack();
    await page.waitForSelector(`[data-testid="file-item-${second}"]`);

    await openFromList(page, second);

    await expectFullSetup(page);
  });

  test("a paper that RSM has shown is not hidden again", async ({ page, request }) => {
    const id = await createFile(request, "Slow pre-paint script");
    await page.goto("/");
    await page.waitForSelector(`[data-testid="file-item-${id}"]`);

    // RSM's prepaint.js sets html.rsm-loading. Served late, it must still run
    // before the paper is in the page.
    await page.route("**/static/prepaint.js", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    const prepaint = page.waitForResponse("**/static/prepaint.js");

    await countLateHides(page);
    await openFromList(page, id);
    await prepaint;

    await expectFullSetup(page);
    expect(await page.evaluate(() => window.__lateHides)).toBe(0);
  });
});
