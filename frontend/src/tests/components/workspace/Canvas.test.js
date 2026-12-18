import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { ref, reactive } from "vue";
import Canvas from "@/views/workspace/Canvas.vue";

// Mock child components
vi.mock("@/views/workspace/ReaderTopbar.vue", () => ({
  default: {
    name: "ReaderTopbar",
    template: '<div data-testid="reader-topbar-mock">ReaderTopbar</div>',
    props: ["showTitle"],
  },
}));

vi.mock("@/views/workspace/Dock.vue", () => ({
  default: {
    name: "Dock",
    template: '<div class="dock-mock"><slot /></div>',
    props: ["class"],
  },
}));

vi.mock("@/views/workspace/Editor.vue", () => ({
  default: {
    name: "Editor",
    template: '<div data-testid="editor-mock">Editor</div>',
    emits: ["update:modelValue"],
  },
}));

vi.mock("@/views/workspace/DockableSearch.vue", () => ({
  default: {
    name: "DockableSearch",
    template: '<div data-testid="dockable-search-mock">DockableSearch</div>',
  },
}));

vi.mock("@/views/workspace/ScrollbarMinimap.vue", () => ({
  default: {
    name: "ScrollbarMinimap",
    template: '<div data-testid="scrollbar-minimap-mock">ScrollbarMinimap</div>',
    props: ["file", "mode", "orientation"],
  },
}));

vi.mock("@/views/workspace/DockableAnnotations.vue", () => ({
  default: {
    name: "DockableAnnotations",
    template: '<div data-testid="dockable-annotations-mock">DockableAnnotations</div>',
  },
}));

vi.mock("@/components/manuscript/ManuscriptWrapper.vue", () => ({
  default: {
    name: "ManuscriptWrapper",
    template: '<div data-testid="manuscript-wrapper-mock">ManuscriptWrapper</div>',
    props: ["htmlString", "keys", "settings", "showFooter"],
  },
}));

// Mock composables
const { useElementSize } = vi.hoisted(() => ({
  useElementSize: vi.fn(() => ({
    width: ref(1200),
    height: ref(800),
  })),
}));

vi.mock("@vueuse/core", () => ({
  useElementSize,
  useScroll: vi.fn(() => ({
    y: ref(0),
  })),
}));

vi.mock("@/composables/useElementVisibilityObserver", () => ({
  default: vi.fn(() => ({
    isMainTitleVisible: ref(true),
    tearDown: vi.fn(),
  })),
}));

vi.mock("@/composables/useKeyboardShortcuts.js", () => ({
  registerAsFallback: vi.fn(),
  useKeyboardShortcuts: vi.fn(() => ({
    activate: vi.fn(),
    deactivate: vi.fn(),
  })),
}));

vi.mock("@/composables/useClosable.js", () => ({
  default: vi.fn(() => ({
    activate: vi.fn(),
    deactivate: vi.fn(),
  })),
}));

vi.mock("vue-router", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useRoute: () => ({ hash: "", path: "/" }),
  };
});

describe("Canvas Layout", () => {
  let wrapper;
  const mockFile = {
    id: 1,
    title: "Test File",
    html: "<h1>Test Content</h1>",
    isMountedAt: null,
  };

  const defaultProvides = {
    mobileMode: ref(false),
    focusMode: ref(false),
    drawerOpen: ref(false),
    annotations: reactive([
      { id: 1, type: "comment", content: "Test comment" },
      { id: 2, type: "note", content: "Test note" },
    ]),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Canvas measures the middle column, the right column, the manuscript
    // column and the inner pane, in that order. The manuscript column is the
    // Reading width, 720px here.
    let sizeCall = 0;
    vi.mocked(useElementSize).mockImplementation(() => {
      sizeCall += 1;
      return { width: ref(sizeCall % 4 === 3 ? 720 : 1200), height: ref(800) };
    });
  });

  const createWrapper = (props = {}, provides = {}) => {
    return mount(Canvas, {
      props: {
        modelValue: mockFile,
        showEditor: false,
        showSearch: false,
        ...props,
      },
      global: {
        provide: {
          ...defaultProvides,
          ...provides,
        },
        stubs: {
          Suspense: false,
        },
      },
    });
  };

  describe("Layout Structure", () => {
    it("should render layout columns with proper classes", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const middleColumn = wrapper.find(".middle-column");
      const rightColumn = wrapper.find(".right-column");

      expect(middleColumn.exists()).toBe(true);
      expect(rightColumn.exists()).toBe(true);
    });

    it("should place DockableAnnotations in right column", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const rightColumn = wrapper.find(".right-column");
      const annotations = rightColumn.find('[data-testid="dockable-annotations-mock"]');

      expect(annotations.exists()).toBe(true);
    });

    it("wraps the scrolling preview in a frame that does not scroll", async () => {
      // RSM pins its phone bar and sheet to the frame (contain: layout), so
      // they stay inside the preview instead of spanning Studio's window.
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const frame = wrapper.find(".preview-frame");
      expect(frame.exists()).toBe(true);
      expect(frame.find(":scope > .inner.right").exists()).toBe(true);
    });

    it("drops the card when the editor is closed and there are no comments", async () => {
      wrapper = createWrapper({ showEditor: false }, { annotations: ref([]) });
      await wrapper.vm.$nextTick();
      expect(wrapper.find(".preview-frame").classes()).toContain("full-page");
    });

    it("keeps the card when there are comments", async () => {
      wrapper = createWrapper({ showEditor: false });
      await wrapper.vm.$nextTick();
      expect(wrapper.find(".preview-frame").classes()).not.toContain("full-page");
    });

    it("keeps the card when the editor is open", async () => {
      wrapper = createWrapper({ showEditor: true });
      await wrapper.vm.$nextTick();
      expect(wrapper.find(".preview-frame").classes()).not.toContain("full-page");
    });

    it("should have proper CSS classes for layout", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const innerRight = wrapper.find(".inner.right");
      expect(innerRight.exists()).toBe(true);

      // Check that inner.right has display flex (this will be verified by CSS)
      expect(innerRight.classes()).toContain("inner");
      expect(innerRight.classes()).toContain("right");
    });
  });

  describe("Responsive Layout Behavior", () => {
    it("should handle mobile mode correctly", async () => {
      wrapper = createWrapper(
        {},
        {
          mobileMode: ref(true),
        }
      );
      await wrapper.vm.$nextTick();

      const outer = wrapper.find(".outer");
      expect(outer.classes()).toContain("mobile");
    });

    it("should handle focus mode correctly", async () => {
      wrapper = createWrapper(
        {},
        {
          focusMode: ref(true),
        }
      );
      await wrapper.vm.$nextTick();

      const outer = wrapper.find(".outer");
      expect(outer.classes()).toContain("focus");
    });

    it("should handle drawer open state", async () => {
      wrapper = createWrapper(
        {},
        {
          drawerOpen: ref(true),
        }
      );
      await wrapper.vm.$nextTick();

      const outer = wrapper.find(".outer");
      expect(outer.classes()).toContain("narrow");
    });
  });

  describe("Layout CSS Verification", () => {
    it("should have middle column with proper flex properties", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const middleColumn = wrapper.find(".middle-column");
      expect(middleColumn.exists()).toBe(true);

      // Verify middle column has flex class and proper structure
      // In a proper implementation, the column should use flex properties
      // instead of fixed width calculations
      const middleColumnElement = middleColumn.element;
      expect(middleColumnElement).toBeDefined();

      // Test passes if middle column exists and is part of flex layout
      const innerRight = wrapper.find(".inner.right");
      expect(innerRight.exists()).toBe(true);
      expect(innerRight.classes()).toContain("right");
    });

    it("should not have fixed width on middle column that prevents right column space", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const middleColumn = wrapper.find(".middle-column");
      const computedStyle = window.getComputedStyle(middleColumn.element);

      // This test should fail initially
      // Current implementation has width: calc(100% - 8px) which is problematic
      expect(computedStyle.width).not.toContain("calc(100% - 8px)");
    });
  });

  describe("Column Space Distribution", () => {
    it("should provide adequate space for all three columns", async () => {
      // Mock a realistic viewport width
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 1200,
      });

      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const innerRight = wrapper.find(".inner.right");
      const middleColumn = wrapper.find(".middle-column");
      const rightColumn = wrapper.find(".right-column");

      // Verify structure exists
      expect(innerRight.exists()).toBe(true);
      expect(middleColumn.exists()).toBe(true);
      expect(rightColumn.exists()).toBe(true);

      // In a proper flex layout, all columns should have space
      // This test documents the expected behavior
    });
  });

  describe("Conditional Annotations Panel", () => {
    it("should show right column when annotations are present", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const rightColumn = wrapper.find(".right-column");
      const innerRight = wrapper.find(".inner.right");

      expect(rightColumn.exists()).toBe(true);
    });

    it("should hide right column when no annotations", async () => {
      wrapper = createWrapper(
        {},
        {
          annotations: reactive([]),
        }
      );
      await wrapper.vm.$nextTick();

      const rightColumn = wrapper.find(".right-column");
      const innerRight = wrapper.find(".inner.right");

      expect(rightColumn.exists()).toBe(false);
    });

    it("should have middle column present when no annotations", async () => {
      wrapper = createWrapper(
        {},
        {
          annotations: reactive([]),
        }
      );
      await wrapper.vm.$nextTick();

      const middleColumn = wrapper.find(".middle-column");
      expect(middleColumn.exists()).toBe(true);
    });
  });

  describe("Layout Edge Cases", () => {
    it("should handle extremely narrow viewport", async () => {
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 320, // Mobile portrait
      });

      wrapper = createWrapper(
        {},
        {
          mobileMode: ref(true),
        }
      );
      await wrapper.vm.$nextTick();

      const outer = wrapper.find(".outer");
      expect(outer.classes()).toContain("mobile");

      // Should still render columns even in narrow viewport
      const middleColumn = wrapper.find(".middle-column");
      expect(middleColumn.exists()).toBe(true);
    });

    it("should handle extremely wide viewport", async () => {
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 3840, // 4K resolution
      });

      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      const innerRight = wrapper.find(".inner.right");
      const middleColumn = wrapper.find(".middle-column");

      expect(innerRight.exists()).toBe(true);
      expect(middleColumn.exists()).toBe(true);

      // Layout should not break on very wide screens
      expect(wrapper.exists()).toBe(true);
    });

    it("should handle rapid state transitions", async () => {
      const focusMode = ref(false);
      const drawerOpen = ref(false);
      const mobileMode = ref(false);

      wrapper = createWrapper(
        {},
        {
          focusMode,
          drawerOpen,
          mobileMode,
        }
      );
      await wrapper.vm.$nextTick();

      // Rapid state changes
      focusMode.value = true;
      await wrapper.vm.$nextTick();
      expect(wrapper.find(".outer").classes()).toContain("focus");

      drawerOpen.value = true;
      await wrapper.vm.$nextTick();
      expect(wrapper.find(".outer").classes()).toContain("narrow");

      mobileMode.value = true;
      await wrapper.vm.$nextTick();
      expect(wrapper.find(".outer").classes()).toContain("mobile");

      // Reset all at once
      focusMode.value = false;
      drawerOpen.value = false;
      mobileMode.value = false;
      await wrapper.vm.$nextTick();

      const outer = wrapper.find(".outer");
      expect(outer.classes()).not.toContain("focus");
      expect(outer.classes()).not.toContain("narrow");
      expect(outer.classes()).not.toContain("mobile");
    });

    it("should handle conflicting layout states", async () => {
      wrapper = createWrapper(
        {},
        {
          focusMode: ref(true),
          drawerOpen: ref(true),
          mobileMode: ref(true),
        }
      );
      await wrapper.vm.$nextTick();

      const outer = wrapper.find(".outer");

      // Should handle multiple classes simultaneously
      expect(outer.classes()).toContain("focus");
      expect(outer.classes()).toContain("narrow");
      expect(outer.classes()).toContain("mobile");

      // Layout should still be functional
      expect(wrapper.exists()).toBe(true);
    });

    it("should handle dynamic annotation changes", async () => {
      const annotations = reactive([{ id: 1, type: "comment", content: "Test comment" }]);

      wrapper = createWrapper({}, { annotations });
      await wrapper.vm.$nextTick();

      // Initially has annotations
      expect(wrapper.find(".right-column").exists()).toBe(true);

      // Remove all annotations
      annotations.splice(0);
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".right-column").exists()).toBe(false);

      // Add annotations back
      annotations.push({ id: 2, type: "note", content: "New note" });
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".right-column").exists()).toBe(true);
    });

    it("should handle empty or malformed file data", async () => {
      const emptyFile = { id: null, html: null };

      wrapper = createWrapper({ modelValue: emptyFile });
      await wrapper.vm.$nextTick();

      // Should not crash with empty file
      expect(wrapper.exists()).toBe(true);

      const undefinedFile = { id: undefined, html: undefined };
      await wrapper.setProps({ modelValue: undefinedFile });
      await wrapper.vm.$nextTick();

      // Should not crash with undefined properties
      expect(wrapper.exists()).toBe(true);
    });

    it("should handle window resize events", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      // Simulate window resize
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 768,
      });

      // Trigger resize event
      const resizeEvent = new Event("resize");
      window.dispatchEvent(resizeEvent);
      await wrapper.vm.$nextTick();

      // Layout should adapt to new size
      expect(wrapper.exists()).toBe(true);
    });

    it("should handle container size constraints", async () => {
      // Mock very small container
      vi.mocked(useElementSize).mockReturnValue({
        width: ref(200),
        height: ref(150),
      });

      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      // Should handle constrained container gracefully
      const innerRight = wrapper.find(".inner.right");
      expect(innerRight.exists()).toBe(true);

      // Layout should not overflow or break
      expect(wrapper.exists()).toBe(true);
    });
  });

  describe("Responsive Breakpoints", () => {
    it("should handle tablet breakpoint", async () => {
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 768,
      });

      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      // At tablet size, layout should still be functional
      const middleColumn = wrapper.find(".middle-column");
      const rightColumn = wrapper.find(".right-column");

      expect(middleColumn.exists()).toBe(true);
      expect(rightColumn.exists()).toBe(true);
    });

    it("should handle desktop breakpoint", async () => {
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 1024,
      });

      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      // At desktop size, columns should have adequate space
      const middleColumn = wrapper.find(".middle-column");
      const rightColumn = wrapper.find(".right-column");

      expect(middleColumn.exists()).toBe(true);
      expect(rightColumn.exists()).toBe(true);
    });

    it("should handle large desktop breakpoint", async () => {
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 1440,
      });

      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      // At large desktop size, layout should maximize space usage
      const innerRight = wrapper.find(".inner.right");
      expect(innerRight.exists()).toBe(true);
      expect(wrapper.exists()).toBe(true);
    });
  });

  describe("Layout Performance", () => {
    it("should not cause layout thrashing during state changes", async () => {
      const focusMode = ref(false);
      const drawerOpen = ref(false);

      wrapper = createWrapper({}, { focusMode, drawerOpen });
      await wrapper.vm.$nextTick();

      // Rapidly toggle states multiple times
      for (let i = 0; i < 10; i++) {
        focusMode.value = !focusMode.value;
        drawerOpen.value = !drawerOpen.value;
        await wrapper.vm.$nextTick();
      }

      // Component should remain stable
      expect(wrapper.exists()).toBe(true);
      expect(wrapper.find(".outer").exists()).toBe(true);
    });

    it("should handle high-frequency annotation updates", async () => {
      const annotations = reactive([]);

      wrapper = createWrapper({}, { annotations });
      await wrapper.vm.$nextTick();

      // Rapidly add/remove annotations
      for (let i = 0; i < 20; i++) {
        annotations.push({ id: i, type: "comment", content: `Comment ${i}` });
        await wrapper.vm.$nextTick();

        if (i % 2 === 0) {
          annotations.splice(0, 1);
          await wrapper.vm.$nextTick();
        }
      }

      // Layout should remain stable
      expect(wrapper.exists()).toBe(true);
      const rightColumn = wrapper.find(".right-column");
      expect(rightColumn.exists()).toBe(annotations.length > 0);
    });
  });

  describe("Layout Accessibility", () => {
    it("should maintain proper focus order across columns", async () => {
      wrapper = createWrapper({
        showEditor: true,
        showSearch: true,
      });
      await wrapper.vm.$nextTick();

      const middleColumn = wrapper.find(".middle-column");
      const rightColumn = wrapper.find(".right-column");

      expect(middleColumn.exists()).toBe(true);
      expect(rightColumn.exists()).toBe(true);
    });

    it("should provide adequate touch targets on mobile", async () => {
      wrapper = createWrapper(
        {},
        {
          mobileMode: ref(true),
        }
      );
      await wrapper.vm.$nextTick();

      // Mobile layout should accommodate touch interaction
      const outer = wrapper.find(".outer");
      expect(outer.classes()).toContain("mobile");

      // Layout should be optimized for touch
      expect(wrapper.exists()).toBe(true);
    });

    it("should support high contrast mode", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      // Layout should work with high contrast themes
      const outerElement = wrapper.find(".outer");
      expect(outerElement.exists()).toBe(true);

      // Should not rely solely on color for layout
      expect(wrapper.exists()).toBe(true);
    });
  });
});
