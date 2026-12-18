import { test, expect } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { getBackendURL } from "../utils/test-config.js";

// Each compile puts new HTML into the preview. RSM sets up the new HTML in
// full, as on a fresh page: the sidebar is there and its buttons work, the
// author block is closed, and a fold button folds its block once.

const SOURCE = `# A paper

:author: {
  :name: Ada Lovelace
  :affiliation: University of London
  :email: ada@example.com
} ::

## Introduction

A first paragraph, with some math $x^2 + y^2 = z^2$.

:theorem: {:label: thm-one}
  Every even number is the sum of two odd numbers.
::

:proof: {:label: prf-one}

  :step: {:label: st-one} Write the number as $2n$. ::

  :step: {:label: st-two}

    :qed:

    :pf: Then $2n = (2n - 1) + 1$. :: ::

::
`;

const viewer = '[data-testid="manuscript-viewer"]';

test.describe("RSM's setup after a compile @auth @desktop-only", () => {
  let baseURL;
  let accessToken;
  let userId;
  let fileId;

  const expectFullSetup = async (page) => {
    await expect(page.locator("html")).toHaveClass(/rail-ready/);
    await expect(page.locator(`${viewer} .proof-rail`)).toHaveClass(/active/);
    await expect(page.locator(`${viewer} .author-block`)).toHaveAttribute("data-authors", "closed");
    await expect(page.locator(`${viewer} .author-details`)).toBeHidden();
    // With the editor open the preview has RSM's phone layout. One click opens
    // a view: a second listener left from an earlier HTML would close it again.
    await page.click(`${viewer} .rail-strip-btn[data-view="reading"]`);
    await expect(page.locator(`${viewer} .proof-rail.open`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(`${viewer} .proof-rail.open`)).toHaveCount(0);
    // One click on a fold button folds or opens its block. RSM keeps the folds,
    // so the proof can start folded.
    const proof = page.locator(`${viewer} #prf-one`);
    const folded = /\bhr-collapsed\b/;
    const wasFolded = folded.test(await proof.getAttribute("class"));
    await proof.hover();
    await proof.locator(":scope > .hr-collapse-zone > button.hr-collapse").click();
    if (wasFolded) await expect(proof).not.toHaveClass(folded);
    else await expect(proof).toHaveClass(folded);
  };

  const compile = async (page, text) => {
    await page.evaluate((text) => {
      const view = window.__cmView;
      view.dispatch({ changes: { from: view.state.doc.length, insert: `\n\n${text}\n` } });
    }, text);
    const response = page.waitForResponse(
      (r) => r.url().includes("/render/private") && r.status() === 200
    );
    await page.click('button:has-text("compile")');
    await response;
    await expect(page.locator(viewer)).toContainText(text);
  };

  test.beforeEach(async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    baseURL = getBackendURL();
    await new AuthHelpers(page).ensureLoggedIn();
    accessToken = await page.evaluate(() => localStorage.getItem("accessToken"));
    userId = await page.evaluate(() => JSON.parse(localStorage.getItem("user")).id);
    const response = await request.post(`${baseURL}/files`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { title: "Set up after a compile", owner_id: userId, source: SOURCE },
    });
    expect(response.ok()).toBe(true);
    fileId = (await response.json()).id;
  });

  test.afterEach(async ({ request }) => {
    await request
      .delete(`${baseURL}/files/${fileId}`, { headers: { Authorization: `Bearer ${accessToken}` } })
      .catch(() => {});
  });

  test("the preview is set up in full after each compile", async ({ page }) => {
    await page.goto(`/file/${fileId}`);
    await page.waitForSelector(`${viewer} .manuscript p`);
    if (!(await page.locator('[data-testid="workspace-editor"]').isVisible())) {
      await page.click('[data-testid="workspace-sidebar"] .sb-item:has-text("source") button');
    }
    await page.waitForFunction(() => window.__provider?.synced === true);

    await compile(page, "A paragraph from the first compile.");
    await expectFullSetup(page);

    await compile(page, "A paragraph from the second compile.");
    await expectFullSetup(page);
  });
});
