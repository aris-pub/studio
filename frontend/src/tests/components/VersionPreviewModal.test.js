/**
 * @file Unit tests for VersionPreviewModal component
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { shallowRef } from "vue";
import { mount } from "@vue/test-utils";
import VersionPreviewModal from "@/views/workspace/VersionPreviewModal.vue";
import Button from "@/components/base/Button.vue";

// Mock API
const mockApi = {
  get: vi.fn(),
};

describe("VersionPreviewModal", () => {
  let wrapper;

  const mockVersion = {
    id: 1,
    version_number: 5,
    version_name: "Before submission",
    created_at: "2025-10-15T15:42:00Z",
    created_by: 1,
  };

  const mockVersionContent = "# Original Content\n\nThis is the first version.";

  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.get.mockResolvedValue({
      data: {
        rsm_content: mockVersionContent,
        current_content: "# Modified Content\n\nThis is modified.",
        version_name: mockVersion.version_name,
        created_at: mockVersion.created_at,
        created_by: mockVersion.created_by,
      },
    });
    // Mock window.addEventListener for ESC key
    global.addEventListener = vi.fn();
    global.removeEventListener = vi.fn();
  });

  afterEach(() => {
    if (wrapper) {
      wrapper.unmount();
    }
  });

  const cmViewRef = shallowRef(null);

  function createWrapper(props = {}, provides = {}) {
    return mount(VersionPreviewModal, {
      props: {
        version: mockVersion,
        fileId: 123,
        isOwner: true,
        ...props,
      },
      global: {
        provide: {
          api: mockApi,
          cmView: cmViewRef,
          ...provides,
        },
        components: {
          Button,
        },
        stubs: {
          IconX: true,
        },
      },
    });
  }

  // Minimal Y.js awareness stub: getStates() returns a Map keyed by clientID, and
  // on/off register "change" listeners that _emit() can fire to simulate join/leave.
  function createMockAwareness(clientIds = [1]) {
    const listeners = new Set();
    const states = new Map(clientIds.map((id) => [id, { user: { id, name: `User ${id}` } }]));
    return {
      getStates: () => states,
      on: (_event, cb) => listeners.add(cb),
      off: (_event, cb) => listeners.delete(cb),
      _setClients(ids) {
        states.clear();
        for (const id of ids) states.set(id, { user: { id, name: `User ${id}` } });
        listeners.forEach((cb) => cb({ added: [], updated: [], removed: [] }));
      },
    };
  }

  describe("mounting and content fetching", () => {
    it("fetches version content on mount", async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      expect(mockApi.get).toHaveBeenCalledWith("/files/123/versions/1/preview");
    });

    it("displays loading state while fetching content", async () => {
      mockApi.get.mockImplementation(() => new Promise(() => {})); // Never resolves
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".loading-state").exists()).toBe(true);
      expect(wrapper.find(".loading-state").text()).toContain("Loading version");
    });

    it("displays error state on fetch failure", async () => {
      mockApi.get.mockRejectedValue(new Error("Network error"));
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".error-state").exists()).toBe(true);
      expect(wrapper.find(".error-state").text()).toContain("Failed to load version content");
    });

    it("can retry after fetch failure", async () => {
      mockApi.get.mockRejectedValueOnce(new Error("Network error"));
      mockApi.get.mockResolvedValue({ data: { rsm_content: mockVersionContent } });

      wrapper = createWrapper();
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".error-state").exists()).toBe(true);

      // Click retry button
      await wrapper.find(".error-state button").trigger("click");
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".version-content").exists()).toBe(true);
      expect(mockApi.get).toHaveBeenCalledTimes(2);
    });
  });

  describe("version content display", () => {
    beforeEach(async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();
    });

    it("displays version content when loaded", () => {
      expect(wrapper.find(".version-content").exists()).toBe(true);
      expect(wrapper.find(".rsm-source").text()).toBe(mockVersionContent);
    });

    it("displays version title with number and name", () => {
      expect(wrapper.find(".version-title").text()).toContain("Version 5");
      expect(wrapper.find(".version-title").text()).toContain("Before submission");
    });

    it("displays version metadata (date)", () => {
      expect(wrapper.find(".version-meta").exists()).toBe(true);
      expect(wrapper.find(".version-date").text()).toBeTruthy();
    });
  });

  describe("close functionality", () => {
    beforeEach(async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();
    });

    it("emits close event when clicking close button", async () => {
      await wrapper.find(".btn-close").trigger("click");

      expect(wrapper.emitted("close")).toBeTruthy();
      expect(wrapper.emitted("close")).toHaveLength(1);
    });

    it("emits close event when clicking backdrop", async () => {
      const backdrop = wrapper.find(".modal-backdrop");
      await backdrop.trigger("click");

      expect(wrapper.emitted("close")).toBeTruthy();
    });

    it("does not close when clicking modal container", async () => {
      await wrapper.find(".modal-container").trigger("click");

      expect(wrapper.emitted("close")).toBeFalsy();
    });

    it("emits close event when clicking Close button in footer", async () => {
      const closeButton = wrapper.findAllComponents({ name: "Button" })[0];
      await closeButton.trigger("click");

      expect(wrapper.emitted("close")).toBeTruthy();
    });

    it("registers ESC key listener on mount", () => {
      expect(global.addEventListener).toHaveBeenCalledWith("keydown", expect.any(Function), {
        capture: true,
      });
    });

    it("removes ESC key listener on unmount", () => {
      wrapper.unmount();

      expect(global.removeEventListener).toHaveBeenCalledWith("keydown", expect.any(Function), {
        capture: true,
      });
    });
  });

  describe("restore functionality for owner", () => {
    let mockDispatch;

    beforeEach(async () => {
      mockDispatch = vi.fn();
      cmViewRef.value = { dispatch: mockDispatch, state: { doc: { length: 50 } } };

      wrapper = createWrapper({ isOwner: true });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();
    });

    afterEach(() => {
      cmViewRef.value = null;
    });

    it("displays restore button for owner", () => {
      expect(wrapper.find('[data-testid="restore-version-button"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="restore-version-button"]').text()).toContain("Restore v5");
    });

    it("shows confirmation dialog when clicking restore", async () => {
      await wrapper.find('[data-testid="restore-version-button"]').trigger("click");

      expect(wrapper.find(".confirmation").exists()).toBe(true);
      expect(wrapper.find(".confirmation-message").text()).toContain("Restore this version");
      expect(wrapper.find(".confirmation-message").text()).toContain("replace the current content");
    });

    it("can cancel restore from confirmation dialog", async () => {
      await wrapper.find('[data-testid="restore-version-button"]').trigger("click");
      expect(wrapper.find(".confirmation").exists()).toBe(true);

      await wrapper.find('[data-testid="cancel-restore-button"]').trigger("click");

      expect(wrapper.find(".confirmation").exists()).toBe(false);
      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it("dispatches version content to cmView on confirm", async () => {
      await wrapper.find('[data-testid="restore-version-button"]').trigger("click");
      await wrapper.find('[data-testid="confirm-restore-button"]').trigger("click");

      expect(mockDispatch).toHaveBeenCalledWith({
        changes: { from: 0, to: 50, insert: mockVersionContent },
      });
    });

    it("emits restored event on successful restore", async () => {
      await wrapper.find('[data-testid="restore-version-button"]').trigger("click");
      await wrapper.find('[data-testid="confirm-restore-button"]').trigger("click");
      await wrapper.vm.$nextTick();

      expect(wrapper.emitted("restored")).toBeTruthy();
      expect(wrapper.emitted("restored")).toHaveLength(1);
    });

    it("shows alert when editor is not available", async () => {
      cmViewRef.value = null;
      const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});

      await wrapper.find('[data-testid="restore-version-button"]').trigger("click");
      await wrapper.find('[data-testid="confirm-restore-button"]').trigger("click");

      expect(alertSpy).toHaveBeenCalledWith(
        "Editor not available. Please open the source editor and try again."
      );

      alertSpy.mockRestore();
    });

    it("shows alert on dispatch failure", async () => {
      const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
      mockDispatch.mockImplementation(() => {
        throw new Error("Dispatch failed");
      });

      await wrapper.find('[data-testid="restore-version-button"]').trigger("click");
      await wrapper.find('[data-testid="confirm-restore-button"]').trigger("click");
      await wrapper.vm.$nextTick();

      expect(alertSpy).toHaveBeenCalledWith("Failed to restore version. Please try again.");
      expect(wrapper.find(".confirmation").exists()).toBe(true);

      alertSpy.mockRestore();
    });

    it("close is allowed after synchronous restore completes", async () => {
      // dispatch is synchronous — isRestoring resets before any UI interaction can occur
      await wrapper.find('[data-testid="restore-version-button"]').trigger("click");
      await wrapper.find('[data-testid="confirm-restore-button"]').trigger("click");
      await wrapper.vm.$nextTick();

      await wrapper.find(".btn-close").trigger("click");

      expect(wrapper.emitted("close")).toBeTruthy();
    });
  });

  describe("restore functionality for non-owner", () => {
    beforeEach(async () => {
      wrapper = createWrapper({ isOwner: false });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();
    });

    it("does not display restore button for non-owner", () => {
      expect(wrapper.find('[data-testid="restore-version-button"]').exists()).toBe(false);
    });

    it("displays owner-only note for non-owner", () => {
      expect(wrapper.find(".owner-only-note").exists()).toBe(true);
      expect(wrapper.find(".owner-only-note").text()).toContain("Only the file owner can restore");
    });
  });

  describe("restore on a read-only file", () => {
    beforeEach(async () => {
      wrapper = createWrapper({ isOwner: true, readOnly: true });
      await wrapper.vm.$nextTick();
    });

    // The source of a read-only file cannot change, and the server would not
    // save a restored version.
    it("does not offer restore, even to the owner", () => {
      expect(wrapper.find('[data-testid="restore-version-button"]').exists()).toBe(false);
    });

    it("says why", () => {
      expect(wrapper.find('[data-testid="restore-read-only-note"]').text()).toBe(
        "A read-only file can't be restored to an earlier version."
      );
    });
  });

  describe("header information", () => {
    beforeEach(async () => {
      wrapper = createWrapper();
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();
    });

    it("displays version number in header", () => {
      expect(wrapper.find(".version-title").text()).toContain("Version 5");
    });

    it("displays version name when present", () => {
      expect(wrapper.find(".version-name").text()).toContain("Before submission");
    });

    it("does not display version name when null", async () => {
      await wrapper.unmount();
      wrapper = createWrapper({
        version: { ...mockVersion, version_name: null },
      });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".version-name").exists()).toBe(false);
    });

    it("formats creation date", () => {
      const dateText = wrapper.find(".version-date").text();
      expect(dateText).toContain("Oct");
      expect(dateText).toContain("15");
      expect(dateText).toContain("2025");
    });
  });

  describe("restore gating by participant count (std-2spq)", () => {
    it("hides restore and shows a note when another participant is present", async () => {
      const awareness = shallowRef(createMockAwareness([1, 2]));
      wrapper = createWrapper({ isOwner: true }, { awareness });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find('[data-testid="restore-version-button"]').exists()).toBe(false);
      const note = wrapper.find('[data-testid="restore-solo-only-note"]');
      expect(note.exists()).toBe(true);
      expect(note.text()).toContain("only one editing");
    });

    it("shows restore when the owner is the sole participant", async () => {
      const awareness = shallowRef(createMockAwareness([1]));
      wrapper = createWrapper({ isOwner: true }, { awareness });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find('[data-testid="restore-version-button"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="restore-solo-only-note"]').exists()).toBe(false);
    });

    it("shows restore when there is no collab session (awareness unavailable)", async () => {
      const awareness = shallowRef(null);
      wrapper = createWrapper({ isOwner: true }, { awareness });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find('[data-testid="restore-version-button"]').exists()).toBe(true);
    });

    it("reactively disables restore when a second participant joins", async () => {
      const mock = createMockAwareness([1]);
      const awareness = shallowRef(mock);
      wrapper = createWrapper({ isOwner: true }, { awareness });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find('[data-testid="restore-version-button"]').exists()).toBe(true);

      mock._setClients([1, 2]);
      await wrapper.vm.$nextTick();

      expect(wrapper.find('[data-testid="restore-version-button"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="restore-solo-only-note"]').exists()).toBe(true);
    });

    it("reactively collapses an open confirmation when a peer joins", async () => {
      const mock = createMockAwareness([1]);
      const awareness = shallowRef(mock);
      wrapper = createWrapper({ isOwner: true }, { awareness });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      await wrapper.find('[data-testid="restore-version-button"]').trigger("click");
      expect(wrapper.find(".confirmation").exists()).toBe(true);

      mock._setClients([1, 2]);
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".confirmation").exists()).toBe(false);
      expect(wrapper.find('[data-testid="restore-solo-only-note"]').exists()).toBe(true);
    });

    it("shows the owner-only note (not the solo note) for a non-owner with peers", async () => {
      const awareness = shallowRef(createMockAwareness([1, 2]));
      wrapper = createWrapper({ isOwner: false }, { awareness });
      await wrapper.vm.$nextTick();
      await wrapper.vm.$nextTick();

      expect(wrapper.find(".owner-only-note").exists()).toBe(true);
      expect(wrapper.find('[data-testid="restore-solo-only-note"]').exists()).toBe(false);
    });
  });
});
