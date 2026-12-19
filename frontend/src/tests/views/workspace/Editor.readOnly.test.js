import { describe, it, expect, vi, afterEach } from "vitest";
import { ref, shallowRef } from "vue";
import { mount } from "@vue/test-utils";
import Editor from "@/views/workspace/Editor.vue";

vi.mock("@/composables/useKeyboardShortcuts.js", () => ({
  useKeyboardShortcuts: vi.fn(),
}));

let wrapper;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const EditorTopbarStub = {
  name: "EditorTopbar",
  props: { modelValue: { default: 0 }, canCompile: { type: Boolean, default: true } },
  emits: ["compile", "upload", "sync-to-preview"],
  template: "<div />",
};

function mountEditor({ readOnly = false, mobile = false } = {}) {
  wrapper = mount(Editor, {
    props: { modelValue: { id: 42, readOnly }, "onUpdate:modelValue": () => {} },
    global: {
      provide: {
        api: { post: vi.fn(), get: vi.fn() },
        showVersion: vi.fn(),
        mobileMode: ref(mobile),
        ytext: shallowRef(null),
      },
      stubs: {
        EditorTopbar: EditorTopbarStub,
        EditorToolbar: { name: "EditorToolbar", template: "<div />" },
        EditorStatusBar: { name: "EditorStatusBar", template: "<div />" },
        EditorCodeMirror: { template: "<div />" },
        EditorFiles: { template: "<div />" },
      },
    },
  });
  return wrapper;
}

const banner = (w) => w.find(".mobile-readonly-banner");

describe("Editor for a read-only file", () => {
  it("shows a Read-only banner with the pencil-off icon", () => {
    const w = mountEditor({ readOnly: true });
    expect(banner(w).exists()).toBe(true);
    expect(banner(w).text()).toBe("Read-only");
    expect(banner(w).find("svg").classes()).toContain("tabler-icon-pencil-off");
  });

  it("has no toolbar, no status bar and no Compile button", () => {
    const w = mountEditor({ readOnly: true });
    expect(w.findComponent({ name: "EditorToolbar" }).exists()).toBe(false);
    expect(w.findComponent({ name: "EditorStatusBar" }).exists()).toBe(false);
    expect(w.findComponent(EditorTopbarStub).props("canCompile")).toBe(false);
  });

  it("keeps the toolbar, status bar and Compile button for an editable file", () => {
    const w = mountEditor({ readOnly: false });
    expect(banner(w).exists()).toBe(false);
    expect(w.findComponent({ name: "EditorToolbar" }).exists()).toBe(true);
    expect(w.findComponent({ name: "EditorStatusBar" }).exists()).toBe(true);
    expect(w.findComponent(EditorTopbarStub).props("canCompile")).toBe(true);
  });

  it("keeps the phone banner with its lock for an editable file on a phone", () => {
    const w = mountEditor({ readOnly: false, mobile: true });
    expect(banner(w).text()).toBe("Read-only on mobile");
    expect(banner(w).find("svg").classes()).toContain("tabler-icon-lock");
  });

  it("says Read-only with pencil-off for a read-only file on a phone", () => {
    const w = mountEditor({ readOnly: true, mobile: true });
    expect(banner(w).text()).toBe("Read-only");
    expect(banner(w).find("svg").classes()).toContain("tabler-icon-pencil-off");
  });
});
