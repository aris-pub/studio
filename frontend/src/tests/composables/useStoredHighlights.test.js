import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { useStoredHighlights } from "@/composables/useStoredHighlights.js";
import { toast } from "@/utils/toast.js";

vi.mock("@/utils/toast.js", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

const anchor = (id, text = "degree matrix") => ({
  id,
  start: { src: "12", offset: 3 },
  end: { src: "12", offset: 3 + text.length },
  text,
  created: 1766100000000,
});

function page() {
  const mount = document.createElement("div");
  mount.innerHTML = '<main class="manuscriptwrapper"><p>text</p></main>';
  return { mount, main: mount.querySelector("main") };
}

function fire(el, action, highlight) {
  el.dispatchEvent(
    new CustomEvent("rsm:highlight", { bubbles: true, detail: { action, highlight } })
  );
}

describe("useStoredHighlights", () => {
  let api;
  let nextId;

  beforeEach(() => {
    vi.clearAllMocks();
    nextId = 100;
    api = {
      get: vi.fn(async () => ({
        data: [
          {
            id: 7,
            file_id: 3,
            color: "green",
            anchor_data: anchor("h-a"),
            selected_text: "degree matrix",
          },
        ],
      })),
      post: vi.fn(async () => ({ data: { id: nextId++ } })),
      put: vi.fn(async () => ({ data: {} })),
      delete: vi.fn(async () => ({})),
    };
  });

  function setup(fileData = { id: 3, readOnly: true }) {
    const file = ref(fileData);
    const stored = useStoredHighlights(api, file);
    const { mount, main } = page();
    mount.addEventListener("rsm:highlight", stored.onEvent);
    return { file, stored, mount, main };
  }

  describe("before RSM sets up the page", () => {
    it("gives RSM the reader's own highlights of a read-only file", async () => {
      const { stored, mount } = setup();
      const options = await stored.prepare(mount);
      expect(api.get).toHaveBeenCalledWith("/annotations/", { params: { file_id: 3 } });
      expect(options).toEqual({ highlights: [{ ...anchor("h-a"), color: "green" }] });
    });

    it("turns highlighting off in an editable file and fetches nothing", async () => {
      const { stored, mount, main } = setup({ id: 3, readOnly: false });
      const options = await stored.prepare(mount);
      expect(main.getAttribute("data-highlights")).toBe("false");
      expect(options).toEqual({});
      expect(api.get).not.toHaveBeenCalled();
    });

    it("leaves highlighting on in a read-only file", async () => {
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      expect(main.hasAttribute("data-highlights")).toBe(false);
    });

    it("fetches once per file, and passes later changes on the next render", async () => {
      const { stored, mount } = setup();
      await stored.prepare(mount);
      fire(mount.querySelector("main"), "create", { ...anchor("h-b", "trees"), color: "pink" });
      await flushPromises();
      const options = await stored.prepare(mount);
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(options.highlights.map((h) => h.id)).toEqual(["h-a", "h-b"]);
    });

    it("fetches again after a reset", async () => {
      const { stored, mount } = setup();
      await stored.prepare(mount);
      stored.reset();
      await stored.prepare(mount);
      expect(api.get).toHaveBeenCalledTimes(2);
    });

    // Highlighting with the old highlights missing would invite duplicates.
    it("turns highlighting off when the highlights cannot be fetched", async () => {
      api.get.mockRejectedValueOnce(new Error("down"));
      const { stored, mount, main } = setup();
      const options = await stored.prepare(mount);
      expect(options).toEqual({});
      expect(main.getAttribute("data-highlights")).toBe("false");
      expect(toast.error).toHaveBeenCalled();
    });
  });

  describe("when the reader changes a highlight", () => {
    it("stores a new highlight", async () => {
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      fire(main, "create", { ...anchor("h-b", "trees"), color: "pink" });
      await flushPromises();
      expect(api.post).toHaveBeenCalledWith("/annotations/", {
        file_id: 3,
        color: "pink",
        anchor_data: anchor("h-b", "trees"),
        selected_text: "trees",
      });
    });

    it("recolors a stored highlight by its row id", async () => {
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      fire(main, "recolor", { ...anchor("h-a"), color: "blue" });
      await flushPromises();
      expect(api.put).toHaveBeenCalledWith("/annotations/7", { color: "blue" });
    });

    it("removes a stored highlight by its row id", async () => {
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      fire(main, "remove", { ...anchor("h-a"), color: "green" });
      await flushPromises();
      expect(api.delete).toHaveBeenCalledWith("/annotations/7");
      expect((await stored.prepare(mount)).highlights).toEqual([]);
    });

    it("stores the new words of a stored highlight by its row id", async () => {
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      fire(main, "move", { ...anchor("h-a", "the degree matrix of a tree"), color: "green" });
      await flushPromises();
      expect(api.put).toHaveBeenCalledWith("/annotations/7", {
        anchor_data: anchor("h-a", "the degree matrix of a tree"),
        selected_text: "the degree matrix of a tree",
      });
      expect((await stored.prepare(mount)).highlights).toEqual([
        { ...anchor("h-a", "the degree matrix of a tree"), color: "green" },
      ]);
    });

    it("stores the new words of a new highlight once it is stored", async () => {
      let resolvePost;
      api.post.mockImplementationOnce(() => new Promise((r) => (resolvePost = r)));
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      fire(main, "create", { ...anchor("h-b", "trees"), color: "pink" });
      fire(main, "move", { ...anchor("h-b", "all trees"), color: "pink" });
      await flushPromises();
      expect(api.put).not.toHaveBeenCalled();
      resolvePost({ data: { id: 55 } });
      await flushPromises();
      expect(api.put).toHaveBeenCalledWith("/annotations/55", {
        anchor_data: anchor("h-b", "all trees"),
        selected_text: "all trees",
      });
    });

    it("tells the reader when the new words cannot be saved", async () => {
      api.put.mockRejectedValueOnce(new Error("down"));
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      fire(main, "move", { ...anchor("h-a", "matrix"), color: "green" });
      await flushPromises();
      expect(toast.error).toHaveBeenCalled();
    });

    it("recolors and removes a new highlight once it is stored", async () => {
      let resolvePost;
      api.post.mockImplementationOnce(() => new Promise((r) => (resolvePost = r)));
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      fire(main, "create", { ...anchor("h-b"), color: "pink" });
      fire(main, "recolor", { ...anchor("h-b"), color: "yellow" });
      fire(main, "remove", { ...anchor("h-b"), color: "yellow" });
      await flushPromises();
      expect(api.put).not.toHaveBeenCalled();
      resolvePost({ data: { id: 55 } });
      await flushPromises();
      expect(api.put).toHaveBeenCalledWith("/annotations/55", { color: "yellow" });
      expect(api.delete).toHaveBeenCalledWith("/annotations/55");
    });

    it("tells the reader when a highlight cannot be saved", async () => {
      api.post.mockRejectedValueOnce(new Error("down"));
      const { stored, mount, main } = setup();
      await stored.prepare(mount);
      fire(main, "create", { ...anchor("h-b"), color: "pink" });
      await flushPromises();
      expect(toast.error).toHaveBeenCalled();
    });

    it("ignores events in an editable file", async () => {
      const { stored, mount, main } = setup({ id: 3, readOnly: false });
      await stored.prepare(mount);
      fire(main, "create", { ...anchor("h-b"), color: "pink" });
      await flushPromises();
      expect(api.post).not.toHaveBeenCalled();
    });
  });
});
