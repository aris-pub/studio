import { test, expect } from "../fixtures.js";

// @auth @auth-interface
import { AuthHelpers } from "../utils/auth-helpers.js";
import { FileHelpers } from "../utils/file-helpers.js";

// The settings drawer shows RSM's Reading panel. Each tile sets the same
// attribute on <html> as the RSM sidebar's tile, saves the choice under the
// same localStorage key (rsm-reading), and changes how the manuscript is drawn.

const SETTINGS = '[data-testid="workspace-sidebar"] .sb-item:has-text("settings") button';
const tile = (control, value) =>
  `.reading-host .reading-row[data-control="${control}"] .reading-opt[data-value="${value}"]`;

const text = (page, prop) =>
  page.evaluate((p) => {
    const el = document.querySelector('[data-testid="manuscript-viewer"] .manuscript p');
    return getComputedStyle(el)[p];
  }, prop);

const saved = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("rsm-reading") || "{}"));

test.describe("Settings drawer: RSM's Reading panel @auth", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await new AuthHelpers(page).fastAuth();
    await page.evaluate(() => localStorage.removeItem("rsm-reading"));
    await new FileHelpers(page).createNewFile();
    await page.waitForSelector('[data-testid="manuscript-viewer"] .manuscript p');
    await page.click(SETTINGS);
    await page.waitForSelector(".reading-host .rail-reading .reading-row");
  });

  test("the drawer has the sidebar's rows and nothing else", async ({ page }) => {
    const rows = await page
      .locator(".reading-host .rail-reading .reading-row")
      .evaluateAll((els) => els.map((e) => e.dataset.control));
    expect(rows).toEqual(["typeface", "size", "leading", "measure", "theme", "minimap"]);
    await expect(page.getByText("Background")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  });

  test("the tiles look like the sidebar's tiles", async ({ page }) => {
    const look = (selector) =>
      page.locator(selector).evaluate((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return { width: r.width, height: r.height, radius: s.borderTopLeftRadius };
      });
    const inDrawer = await look(tile("size", "2"));

    // RSM's strip is under the drawer, so the drawer closes first. With the
    // editor open the preview is narrow and RSM draws its larger phone tiles,
    // so the editor closes too.
    await page.click(SETTINGS);
    if (await page.locator('[data-testid="workspace-editor"]').isVisible()) {
      await page.click('[data-testid="workspace-sidebar"] .sb-item:has-text("source") button');
    }
    await expect(page.locator("html")).not.toHaveClass(/rail-phone/);
    await page.click('[data-testid="manuscript-viewer"] .rail-strip-btn[data-view="reading"]');
    const sidebarTile =
      '#rsm-sidebar.open .reading-row[data-control="size"] .reading-opt[data-value="2"]';
    await expect(page.locator(sidebarTile)).toBeVisible();
    const inSidebar = await look(sidebarTile);

    expect(inSidebar.width).toBeGreaterThan(0);
    expect(inDrawer).toEqual(inSidebar);
  });

  test("Typeface sets the face of the text", async ({ page }) => {
    await page.click(tile("typeface", "serif"));
    await expect(page.locator("html")).toHaveAttribute("data-reading-typeface", "serif");
    expect(await text(page, "fontFamily")).toContain("Source Serif 4");
    expect((await saved(page)).typeface).toBe("serif");
  });

  test("Size sets the size of the text", async ({ page }) => {
    const before = parseFloat(await text(page, "fontSize"));
    await page.click(tile("size", "4"));
    await expect(page.locator("html")).toHaveAttribute("data-reading-size", "4");
    expect(parseFloat(await text(page, "fontSize"))).toBeCloseTo(before * 1.25, 0);
    expect((await saved(page)).size).toBe("4");
  });

  test("Line height sets the space between lines", async ({ page }) => {
    await page.click(tile("leading", "loose"));
    await expect(page.locator("html")).toHaveAttribute("data-reading-leading", "loose");
    const ratio =
      parseFloat(await text(page, "lineHeight")) / parseFloat(await text(page, "fontSize"));
    expect(ratio).toBeCloseTo(1.85, 1);
    expect((await saved(page)).leading).toBe("loose");
  });

  test("Width sets the width of the text column, which stays inside the column", async ({
    page,
  }) => {
    const box = () =>
      page.evaluate(() => {
        const p = document
          .querySelector('[data-testid="manuscript-viewer"] .manuscript p')
          .getBoundingClientRect();
        const dock = document.querySelector(".dock.main").getBoundingClientRect();
        return { left: p.left, right: p.right, width: p.width, dock: [dock.left, dock.right] };
      });
    const inside = (b) => {
      expect(b.left).toBeGreaterThanOrEqual(b.dock[0]);
      expect(b.right).toBeLessThanOrEqual(b.dock[1]);
    };
    inside(await box());
    await page.click(tile("measure", "narrow"));
    await page.waitForTimeout(400);
    const narrow = await box();
    inside(narrow);
    await page.click(tile("measure", "wide"));
    await page.waitForTimeout(400);
    const wide = await box();
    inside(wide);
    await expect(page.locator("html")).toHaveAttribute("data-reading-measure", "wide");
    expect(wide.width).toBeGreaterThan(narrow.width + 100);
    expect((await saved(page)).measure).toBe("wide");
  });

  test("Theme sets light and dark", async ({ page }) => {
    const background = () =>
      page.evaluate(() => {
        const el = document.querySelector('[data-testid="manuscript-viewer"] .manuscriptwrapper');
        const [r, g, b] = getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number);
        return (r + g + b) / 3;
      });
    // The colour changes over a 0.3 s transition.
    await page.click(tile("theme", "dark"));
    await expect(page.locator("html")).toHaveClass(/\bdark-theme\b/);
    await expect.poll(background).toBeLessThan(80);
    await page.click(tile("theme", "light"));
    await expect(page.locator("html")).toHaveClass(/\blight-theme\b/);
    await expect.poll(background).toBeGreaterThan(200);
    expect((await saved(page)).theme).toBe("light");
  });

  test("Map shows and hides the map", async ({ page }) => {
    await expect(page.locator(".rsm-minimap")).toBeVisible();
    await page.click(tile("minimap", "off"));
    await expect(page.locator("html")).toHaveAttribute("data-reading-minimap", "off");
    await expect(page.locator(".rsm-minimap")).toBeHidden();
    await page.click(tile("minimap", "on"));
    await expect(page.locator(".rsm-minimap")).toBeVisible();
    expect((await saved(page)).minimap).toBe("on");
  });

  test("saved choices apply when the document opens again", async ({ page }) => {
    await page.click(tile("leading", "tight"));
    await page.click(tile("typeface", "serif"));
    await page.reload();
    await page.waitForSelector('[data-testid="manuscript-viewer"] .manuscript p');
    await expect(page.locator("html")).toHaveAttribute("data-reading-leading", "tight");
    expect(await text(page, "fontFamily")).toContain("Source Serif 4");
    await page.click(SETTINGS);
    await expect(page.locator(tile("leading", "tight"))).toHaveAttribute("aria-pressed", "true");
  });

  test("a choice in the drawer shows in the preview's own Reading view", async ({ page }) => {
    // The preview carries RSM's sidebar, which has its own Reading view. Both
    // panels set the same choices, so both show the same tile as pressed.
    await page.click(tile("leading", "tight"));
    const inPreview = `[data-testid="manuscript-viewer"] .rail-reading .reading-row[data-control="leading"] .reading-opt[data-value="tight"]`;
    await expect(page.locator(inPreview)).toHaveAttribute("aria-pressed", "true");
  });
});
