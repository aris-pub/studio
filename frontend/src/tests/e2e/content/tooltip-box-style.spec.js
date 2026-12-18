// @auth @auth-content
import { test, expect } from "../fixtures.js";
import { AuthHelpers } from "../utils/auth-helpers.js";
import { createTestFile, deleteTestFile } from "../yjs-helpers.js";

// braiid.css styles the tooltip box inside a cascade layer. Unlayered CSS beats
// every layer, so tooltipster's own stylesheet has to load in the vendor layer,
// or its default dark box (#565656 with a 2px black border) shows behind the
// rounded corners of RSM's tooltip.

const RSM_SOURCE_WITH_REFERENCE = `# Tooltip Box Test

Here is an important equation:

:mathblock:{
  :label: eqn-quadratic
}
x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}
::

The quadratic formula :ref:eqn-quadratic:: is used to solve quadratic equations.
`;

test.describe("Tooltip box style @auth @desktop-only", () => {
  let token;
  let userId;

  test.beforeEach(async ({ page }) => {
    await new AuthHelpers(page).fastAuth();
    token = await page.evaluate(() => localStorage.getItem("accessToken"));
    userId = await page.evaluate(() => JSON.parse(localStorage.getItem("user")).id);
  });

  test("the tooltip box has RSM's background, border and radius", async ({ page, request }) => {
    const fileId = await createTestFile(request, token, userId, RSM_SOURCE_WITH_REFERENCE);

    try {
      await page.goto(`/file/${fileId}`);
      await expect(page.locator('[data-testid="manuscript-viewer"]')).toBeVisible();

      const reference = page.locator('[data-testid="manuscript-viewer"] a.reference').first();
      await expect(reference).toBeVisible();
      await reference.hover();
      await page.waitForSelector(".tooltipster-box");

      // The probe sits next to the box, so both read the same custom properties.
      const styles = await page.evaluate(() => {
        const read = (el) => {
          const s = getComputedStyle(el);
          return {
            backgroundColor: s.backgroundColor,
            borderTopWidth: s.borderTopWidth,
            borderTopStyle: s.borderTopStyle,
            borderTopColor: s.borderTopColor,
            borderTopLeftRadius: s.borderTopLeftRadius,
          };
        };
        const box = document.querySelector(".tooltipster-box");
        const probe = document.createElement("div");
        probe.style.cssText =
          "background: var(--surface-page);" +
          "border: var(--border-thin) solid var(--border-primary);" +
          "border-radius: var(--radius-xl);";
        box.parentElement.appendChild(probe);
        const result = { box: read(box), rsm: read(probe) };
        probe.remove();
        return result;
      });

      expect(styles.box).toEqual(styles.rsm);
      expect(styles.box.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      expect(styles.box.backgroundColor).not.toBe("rgb(86, 86, 86)");
    } finally {
      await deleteTestFile(request, token, fileId);
    }
  });
});
