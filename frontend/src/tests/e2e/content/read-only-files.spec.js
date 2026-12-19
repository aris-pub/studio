import { test, expect } from "../fixtures.js";

// @auth
import { AuthHelpers } from "../utils/auth-helpers.js";
import { FileHelpers } from "../utils/file-helpers.js";
import { getBackendURL } from "../utils/test-config.js";

// Read-only files (std-vmhn). The owner makes a file read-only, and it never
// goes back. Nobody can change the source of a read-only file, and readers can
// highlight its paper. Each person's highlights are stored in Studio. "Make
// editable" makes an editable copy without highlights, and Duplicate makes an
// exact copy with the person's own highlights.

const source = `# Read-only paper

## Intro

Let the graph have an adjacency matrix and a degree matrix, and call two graphs similar.
`;

const viewer = '[data-testid="manuscript-viewer"]';
const sidebar = '[data-testid="workspace-sidebar"]';

test.describe("Read-only files @auth", () => {
  let baseURL;
  let accessToken;
  let fileId;

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  test.beforeEach(async ({ page }) => {
    baseURL = getBackendURL();
    await new AuthHelpers(page).ensureLoggedIn();
    accessToken = await page.evaluate(() => localStorage.getItem("accessToken"));
    const userId = await page.evaluate(() => JSON.parse(localStorage.getItem("user")).id);
    const response = await page.request.post(`${baseURL}/files`, {
      headers: auth(),
      data: { title: "Read-only paper", owner_id: userId, source },
    });
    expect(response.ok()).toBe(true);
    fileId = (await response.json()).id;
  });

  test.afterEach(async ({ request }) => {
    await request.delete(`${baseURL}/files/${fileId}`, { headers: auth() }).catch(() => {});
  });

  const openFile = async (page) => {
    await page.goto(`/file/${fileId}`);
    await page.waitForSelector(`${viewer} .manuscript p`);
    await expect(page.locator("html")).toHaveClass(/rail-ready/);
  };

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
        document.dispatchEvent(new Event("selectionchange"));
      },
      { viewer, text }
    );

  const mark = (page, text) => page.locator(`${viewer} mark.rsm-hl`).filter({ hasText: text });

  const highlightCount = async (page, id = fileId) => {
    const r = await page.request.get(`${baseURL}/annotations/`, {
      headers: auth(),
      params: { file_id: id },
    });
    return (await r.json()).length;
  };

  const fileIdsBefore = async (page) => {
    const uid = await page.evaluate(() => JSON.parse(localStorage.getItem("user")).id);
    const r = await page.request.get(`${baseURL}/users/${uid}/files`, { headers: auth() });
    return new Set((await r.json()).map((f) => f.id));
  };

  test("an editable file has no highlighting", async ({ page }) => {
    await openFile(page);
    await expect(page.locator(`${viewer} main.manuscriptwrapper`)).toHaveAttribute(
      "data-highlights",
      "false"
    );
    await select(page, "adjacency matrix");
    await page.waitForTimeout(300);
    await expect(page.locator(".rsm-hl-row")).toBeHidden();
  });

  test("the owner makes the file read-only from the File drawer, and the source locks", async ({
    page,
  }) => {
    await openFile(page);
    await page.click(`${sidebar} .sb-item:has-text("file") button`);
    const box = page.locator('[data-testid="read-only-switch"] input[type="checkbox"]');
    await expect(box).not.toBeChecked();
    await page.locator('[data-testid="read-only-switch"] label').click();
    const ask = page.getByRole("dialog").filter({ hasText: "Make read-only?" });
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Make read-only" }).click();
    await expect(box).toBeChecked();
    await expect(box).toBeDisabled();

    await page.click(`${sidebar} .sb-item:has-text("source") button`);
    const banner = page.locator(".mobile-readonly-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toHaveText("Read-only");
    await expect(banner.locator("svg.tabler-icon-pencil-off")).toBeVisible();
    await expect(page.getByRole("button", { name: /compile/i })).toHaveCount(0);

    const editor = page.locator(".cm-content");
    await expect(editor).toHaveAttribute("contenteditable", "false");
    expect(await page.evaluate(() => window.__cmView.state.readOnly)).toBe(true);
    const before = await editor.textContent();
    await editor.click({ force: true });
    // insertText sends no key events, so Studio's one-key shortcuts stay out of it.
    await page.keyboard.insertText("typed text");
    await page.waitForTimeout(500);
    expect(await editor.textContent()).toBe(before);

    const r = await page.request.get(`${baseURL}/files/${fileId}`, { headers: auth() });
    const data = await r.json();
    expect(data.read_only).toBe(true);
    expect(data.source).toBe(source);
  });

  test("highlights in a read-only file stay after a reload, and making it editable deletes them", async ({
    page,
  }) => {
    await page.request.put(`${baseURL}/files/${fileId}/read-only`, {
      headers: auth(),
      data: { read_only: true },
    });
    await openFile(page);

    await select(page, "adjacency matrix");
    await page.locator('.rsm-hl-row .rsm-hl-swatch[data-color="green"]').click();
    await expect(mark(page, "adjacency matrix")).toHaveCount(1);
    await expect.poll(() => highlightCount(page)).toBe(1);

    await openFile(page);
    await expect(mark(page, "adjacency matrix")).toHaveCount(1);
    await expect(mark(page, "adjacency matrix")).toHaveAttribute("data-color", "green");

    // Recolor, then reload: the new color is stored.
    await mark(page, "adjacency matrix").click();
    await page.locator('.rsm-hl-row .rsm-hl-swatch[data-color="blue"]').click();
    await expect(mark(page, "adjacency matrix")).toHaveAttribute("data-color", "blue");
    await page.waitForTimeout(500);
    await openFile(page);
    await expect(mark(page, "adjacency matrix")).toHaveAttribute("data-color", "blue");

    // The checkbox cannot be turned off: a read-only file stays read-only.
    await page.click(`${sidebar} .sb-item:has-text("file") button`);
    const box = page.locator('[data-testid="read-only-switch"] input[type="checkbox"]');
    await expect(box).toBeChecked();
    await expect(box).toBeDisabled();
  });

  test("Make editable opens an editable copy without highlights, and the original keeps them", async ({
    page,
  }) => {
    await page.request.put(`${baseURL}/files/${fileId}/read-only`, {
      headers: auth(),
      data: { read_only: true },
    });
    await openFile(page);
    await select(page, "adjacency matrix");
    await page.locator('.rsm-hl-row .rsm-hl-swatch[data-color="green"]').click();
    await expect.poll(() => highlightCount(page)).toBe(1);
    const before = await fileIdsBefore(page);

    const files = new FileHelpers(page);
    await files.navigateToHome();
    await files.openFileMenu(fileId);
    const item = page.locator('[data-testid="file-menu-read-only"]');
    await expect(item).toHaveText("Make editable");
    await item.click();

    await page.waitForURL(
      (url) => /\/file\/\d+$/.test(url.pathname) && !url.pathname.endsWith(`/${fileId}`)
    );
    const copyId = Number(page.url().split("/").pop());
    expect(before.has(copyId)).toBe(false);
    await page.waitForSelector(`${viewer} .manuscript p`);
    await expect(mark(page, "adjacency matrix")).toHaveCount(0);
    await page.click(`${sidebar} .sb-item:has-text("source") button`);
    await expect(page.locator(".mobile-readonly-banner")).toHaveCount(0);

    const copy = await (
      await page.request.get(`${baseURL}/files/${copyId}`, { headers: auth() })
    ).json();
    expect(copy.read_only).toBe(false);
    expect(copy.source).toBe(source);
    const original = await (
      await page.request.get(`${baseURL}/files/${fileId}`, { headers: auth() })
    ).json();
    expect(original.read_only).toBe(true);
    expect(await highlightCount(page)).toBe(1);
    await page.request.delete(`${baseURL}/files/${copyId}`, { headers: auth() });
  });

  test("Duplicate copies a read-only file exactly, with my highlights", async ({ page }) => {
    await page.request.put(`${baseURL}/files/${fileId}/read-only`, {
      headers: auth(),
      data: { read_only: true },
    });
    await openFile(page);
    await select(page, "adjacency matrix");
    await page.locator('.rsm-hl-row .rsm-hl-swatch[data-color="pink"]').click();
    await expect.poll(() => highlightCount(page)).toBe(1);
    const before = await fileIdsBefore(page);

    await page.click(`${sidebar} .sb-item:has-text("file") button`);
    await page.locator(".action-row").filter({ hasText: "Duplicate" }).click();
    let copyId;
    await expect
      .poll(async () => {
        copyId = [...(await fileIdsBefore(page))].find((id) => !before.has(id));
        return copyId;
      })
      .toBeTruthy();

    const copy = await (
      await page.request.get(`${baseURL}/files/${copyId}`, { headers: auth() })
    ).json();
    expect(copy.read_only).toBe(true);
    await page.goto(`/file/${copyId}`);
    await page.waitForSelector(`${viewer} .manuscript p`);
    await expect(mark(page, "adjacency matrix")).toHaveAttribute("data-color", "pink");
    await page.request.delete(`${baseURL}/files/${copyId}`, { headers: auth() });
  });

  test("the home list marks a read-only file and its menu switches it", async ({ page }) => {
    const files = new FileHelpers(page);
    await files.navigateToHome();
    const row = await files.getFileItem(fileId);
    await expect(row).toBeVisible();
    await expect(row.locator('[data-testid="read-only-icon"]')).toHaveCount(0);

    await files.openFileMenu(fileId);
    const item = page.locator('[data-testid="file-menu-read-only"]');
    await expect(item).toHaveText("Make read-only");
    await item.click();
    const ask = page.getByRole("dialog").filter({ hasText: "Make read-only?" });
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Make read-only" }).click();

    await expect(row.locator('[data-testid="read-only-icon"]')).toBeVisible();
    const r = await page.request.get(`${baseURL}/files/${fileId}`, { headers: auth() });
    expect((await r.json()).read_only).toBe(true);
  });
});
