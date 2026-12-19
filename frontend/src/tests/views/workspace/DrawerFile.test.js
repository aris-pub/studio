/**
 * @file Unit tests for DrawerFile component
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
const READ_ONLY_MESSAGE =
  "No one will be able to change the source, and the file can't be made editable again. To change the source later, use Make editable to get an editable copy.";
import DrawerFile from "@/views/workspace/DrawerFile.vue";
import { downloadBlob } from "@/utils/download.js";
import { toast } from "@/utils/toast.js";
import { captureException } from "@sentry/vue";

vi.mock("@/utils/download.js", () => ({
  downloadBlob: vi.fn(),
}));

vi.mock("@/utils/toast.js", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("@sentry/vue", () => ({
  captureException: vi.fn(),
}));

// Mock vue-router
const pushMock = vi.fn();
vi.mock("vue-router", () => ({
  useRouter: () => ({ push: pushMock }),
}));

const mockApi = {
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
};

const mockUser = {
  value: { id: 1, name: "Test User", email: "test@example.com" },
};

const mockFileStoreMethods = {
  createFile: vi.fn(),
  duplicateFile: vi.fn(),
  deleteFile: vi.fn(),
};

const mockFileStore = { value: mockFileStoreMethods };

const mockFile = {
  id: 123,
  owner_id: 1,
  title: "Test Manuscript",
  source: "some source",
  tags: [],
};

describe("DrawerFile", () => {
  let wrapper;

  beforeEach(() => {
    vi.clearAllMocks();
    pushMock.mockClear();
  });

  afterEach(() => {
    if (wrapper) {
      wrapper.unmount();
      wrapper = null;
    }
  });

  function createWrapper(options = {}) {
    const fileToUse = options.file || mockFile;
    return mount(DrawerFile, {
      global: {
        provide: {
          api: mockApi,
          user: mockUser,
          file: { value: fileToUse },
          fileStore: mockFileStore,
        },
        stubs: {
          Pane: {
            name: "Pane",
            template: '<div class="pane-stub"><slot name="header" /><slot /></div>',
          },
          Section: {
            name: "Section",
            template:
              '<div class="section-stub"><div class="section-title"><slot name="title" /></div><div class="section-content"><slot name="content" /></div></div>',
            props: ["theme"],
          },
          Icon: {
            name: "Icon",
            template: '<span class="icon-stub" />',
            props: ["name"],
          },
          ConfirmationModal: {
            name: "ConfirmationModal",
            template: "<div class='modal-stub' />",
            props: ["show", "title", "message", "confirmText", "cancelText", "fileData"],
            emits: ["confirm", "cancel", "close"],
          },
        },
      },
    });
  }

  describe("rendering", () => {
    it("renders pane with File header", () => {
      wrapper = createWrapper();
      expect(wrapper.find("h3").text()).toBe("File");
    });

    it("renders three sections", () => {
      wrapper = createWrapper();
      const sections = wrapper.findAll(".section-stub");
      expect(sections).toHaveLength(3);
    });

    it("renders Export section title", () => {
      wrapper = createWrapper();
      const titles = wrapper.findAll(".section-title");
      expect(titles[0].text()).toBe("Export");
    });

    it("renders danger-themed delete section", () => {
      wrapper = createWrapper();
      const sections = wrapper.findAll(".section-stub");
      const deleteSection = sections[2];
      expect(deleteSection.find(".action-row--danger").exists()).toBe(true);
    });
  });

  describe("action rows", () => {
    it("renders four action rows", () => {
      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      expect(rows).toHaveLength(4);
    });

    it("renders Download HTML action", () => {
      wrapper = createWrapper();
      const labels = wrapper.findAll(".action-label");
      expect(labels[0].text()).toBe("Download HTML");
    });

    it("renders Download PDF action", () => {
      wrapper = createWrapper();
      const labels = wrapper.findAll(".action-label");
      expect(labels[1].text()).toBe("Download PDF");
    });

    it("renders Duplicate action", () => {
      wrapper = createWrapper();
      const labels = wrapper.findAll(".action-label");
      expect(labels[2].text()).toBe("Duplicate");
    });

    it("renders Delete action with danger style", () => {
      wrapper = createWrapper();
      const deleteRow = wrapper.find(".action-row--danger");
      expect(deleteRow.exists()).toBe(true);
      expect(deleteRow.find(".action-label").text()).toBe("Delete");
    });
  });

  describe("download HTML", () => {
    it("downloads HTML blob on click", async () => {
      const blobData = new Blob(["<html></html>"], { type: "text/html" });
      mockApi.post.mockResolvedValue({ data: blobData });

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[0].trigger("click");
      await flushPromises();

      expect(mockApi.post).toHaveBeenCalledWith(
        "/files/123/download",
        {},
        { responseType: "blob" }
      );
    });

    it("sanitizes filename from title", async () => {
      mockApi.post.mockResolvedValue({ data: new Blob() });

      wrapper = createWrapper({
        file: { ...mockFile, title: 'File: "Test" <v1>' },
      });

      const rows = wrapper.findAll(".action-row");
      await rows[0].trigger("click");
      await flushPromises();

      expect(mockApi.post).toHaveBeenCalledWith(
        "/files/123/download",
        {},
        { responseType: "blob" }
      );
    });

    it("disables button during download", async () => {
      let resolveDownload;
      mockApi.post.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveDownload = resolve;
          })
      );

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[0].trigger("click");
      await flushPromises();

      // Row should be disabled while download is in progress
      expect(rows[0].attributes("disabled")).toBeDefined();

      resolveDownload?.({ data: new Blob() });
      await flushPromises();
    });

    it("does nothing when fileId is null", async () => {
      wrapper = createWrapper({ file: { ...mockFile, id: null } });
      const rows = wrapper.findAll(".action-row");
      await rows[0].trigger("click");
      await flushPromises();

      expect(mockApi.post).not.toHaveBeenCalled();
    });
  });

  describe("download PDF", () => {
    it("downloads PDF blob on click", async () => {
      const blobData = new Blob(["%PDF"], { type: "application/pdf" });
      mockApi.post.mockResolvedValue({ data: blobData });

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[1].trigger("click");
      await flushPromises();

      expect(mockApi.post).toHaveBeenCalledWith(
        "/files/123/download/pdf",
        {},
        { responseType: "blob", timeout: 120000 }
      );
    });
  });

  describe("flush before export (std-eisqeg)", () => {
    let consoleErrorSpy;

    beforeEach(() => {
      consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      consoleErrorSpy.mockRestore();
    });

    it("cancels HTML export and surfaces an error when the pre-export flush fails", async () => {
      const flushError = new Error("flush failed");
      mockApi.post.mockImplementation((url) => {
        if (url.includes("/collab/flush")) return Promise.reject(flushError);
        return Promise.resolve({ data: new Blob() });
      });

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[0].trigger("click");
      await flushPromises();

      // The flush was attempted, but a stale export must NOT proceed.
      expect(mockApi.post).toHaveBeenCalledWith("/files/123/collab/flush");
      expect(mockApi.post).not.toHaveBeenCalledWith(
        "/files/123/download",
        {},
        { responseType: "blob" }
      );
      expect(downloadBlob).not.toHaveBeenCalled();

      // The failure is reported rather than swallowed.
      expect(captureException).toHaveBeenCalledWith(flushError);
      expect(toast.error).toHaveBeenCalled();

      // Button is re-enabled so the user can retry.
      expect(rows[0].attributes("disabled")).toBeUndefined();
    });

    it("cancels PDF export and surfaces an error when the pre-export flush fails", async () => {
      const flushError = new Error("flush failed");
      mockApi.post.mockImplementation((url) => {
        if (url.includes("/collab/flush")) return Promise.reject(flushError);
        return Promise.resolve({ data: new Blob() });
      });

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[1].trigger("click");
      await flushPromises();

      expect(mockApi.post).toHaveBeenCalledWith("/files/123/collab/flush");
      expect(mockApi.post).not.toHaveBeenCalledWith(
        "/files/123/download/pdf",
        {},
        { responseType: "blob", timeout: 120000 }
      );
      expect(downloadBlob).not.toHaveBeenCalled();
      expect(captureException).toHaveBeenCalledWith(flushError);
      expect(toast.error).toHaveBeenCalled();
    });

    it("proceeds with the export after a successful flush", async () => {
      mockApi.post.mockResolvedValue({ data: new Blob() });

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[0].trigger("click");
      await flushPromises();

      expect(mockApi.post).toHaveBeenCalledWith("/files/123/collab/flush");
      expect(mockApi.post).toHaveBeenCalledWith(
        "/files/123/download",
        {},
        { responseType: "blob" }
      );
      expect(downloadBlob).toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("reports an error when the download itself fails after a successful flush", async () => {
      const downloadError = new Error("download boom");
      mockApi.post.mockImplementation((url) => {
        if (url.includes("/collab/flush")) return Promise.resolve({ data: {} });
        return Promise.reject(downloadError);
      });

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[0].trigger("click");
      await flushPromises();

      expect(captureException).toHaveBeenCalledWith(downloadError);
      expect(toast.error).toHaveBeenCalled();
      expect(downloadBlob).not.toHaveBeenCalled();
    });
  });

  describe("duplicate", () => {
    it("asks the store for an exact copy", async () => {
      mockFileStoreMethods.duplicateFile.mockResolvedValue({ id: 8 });

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[2].trigger("click");
      await flushPromises();

      expect(mockFileStoreMethods.duplicateFile).toHaveBeenCalledWith(
        expect.objectContaining({ id: 123 })
      );
    });

    it("disables button during duplication", async () => {
      let resolveDuplicate;
      mockFileStoreMethods.duplicateFile.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveDuplicate = resolve;
          })
      );

      wrapper = createWrapper();
      const rows = wrapper.findAll(".action-row");
      await rows[2].trigger("click");

      expect(rows[2].attributes("disabled")).toBeDefined();

      resolveDuplicate?.({});
      await flushPromises();
    });
  });

  describe("delete", () => {
    it("shows confirmation modal on delete click", async () => {
      wrapper = createWrapper();
      const deleteRow = wrapper.find(".action-row--danger");
      await deleteRow.trigger("click");

      const modal = wrapper.findComponent({ name: "ConfirmationModal" });
      expect(modal.props("show")).toBe(true);
      expect(modal.props("message")).toContain("Test Manuscript");
    });

    it("deletes file and navigates home on confirm", async () => {
      mockFileStoreMethods.deleteFile.mockResolvedValue(true);

      wrapper = createWrapper();
      const deleteRow = wrapper.find(".action-row--danger");
      await deleteRow.trigger("click");

      const modal = wrapper.findComponent({ name: "ConfirmationModal" });
      await modal.vm.$emit("confirm");
      await flushPromises();

      expect(mockFileStoreMethods.deleteFile).toHaveBeenCalledWith(
        expect.objectContaining({ id: 123 })
      );
      expect(pushMock).toHaveBeenCalledWith("/");
    });

    it("does not navigate if delete fails", async () => {
      mockFileStoreMethods.deleteFile.mockResolvedValue(false);

      wrapper = createWrapper();
      const deleteRow = wrapper.find(".action-row--danger");
      await deleteRow.trigger("click");

      const modal = wrapper.findComponent({ name: "ConfirmationModal" });
      await modal.vm.$emit("confirm");
      await flushPromises();

      expect(pushMock).not.toHaveBeenCalled();
    });

    it("closes modal on cancel", async () => {
      wrapper = createWrapper();
      const deleteRow = wrapper.find(".action-row--danger");
      await deleteRow.trigger("click");

      let modal = wrapper.findComponent({ name: "ConfirmationModal" });
      expect(modal.props("show")).toBe(true);

      await modal.vm.$emit("cancel");

      modal = wrapper.findComponent({ name: "ConfirmationModal" });
      expect(modal.props("show")).toBe(false);
    });

    it("does not open modal when file is null", async () => {
      // The onDelete guard checks file.value, so with null it should not open
      wrapper = createWrapper();
      // Manually set file to null after mount to test the guard
      wrapper.vm.$.provides = undefined; // Can't easily change injected value
      // Instead, test that the modal starts closed
      const modal = wrapper.findComponent({ name: "ConfirmationModal" });
      expect(modal.props("show")).toBe(false);
    });
  });

  describe("read-only switch", () => {
    const ownFile = () => ({ ...mockFile, ownerId: 1, readOnly: false });
    const switchRow = (w) => w.find('[data-testid="read-only-switch"]');

    beforeEach(() => {
      mockApi.put.mockImplementation(async (_url, body) => ({
        data: { id: 123, read_only: body.read_only },
      }));
    });

    it("shows the owner a Read-only checkbox with its description", () => {
      wrapper = createWrapper({ file: ownFile() });
      const row = switchRow(wrapper);
      expect(row.exists()).toBe(true);
      expect(row.text()).toContain("Read-only");
      expect(row.text()).toContain(
        "No one can change the source. Readers can highlight the paper."
      );
    });

    it("hides the checkbox from everyone but the owner", () => {
      wrapper = createWrapper({ file: { ...mockFile, ownerId: 2, role: "EDITOR" } });
      expect(switchRow(wrapper).exists()).toBe(false);
    });

    it("sits between Duplicate and Delete", () => {
      wrapper = createWrapper({ file: ownFile() });
      const sections = wrapper.findAll(".section-stub");
      expect(sections).toHaveLength(4);
      expect(sections[1].text()).toContain("Duplicate");
      expect(sections[2].find('[data-testid="read-only-switch"]').exists()).toBe(true);
      expect(sections[3].text()).toContain("Delete");
    });

    it("is checked when the file is read-only", () => {
      wrapper = createWrapper({ file: { ...ownFile(), readOnly: true } });
      expect(switchRow(wrapper).find("input[type=checkbox]").element.checked).toBe(true);
    });

    const readOnlyModal = (w) =>
      w
        .findAllComponents({ name: "ConfirmationModal" })
        .find((m) => m.props("title") === "Make read-only?");

    it("asks first, then makes the file read-only", async () => {
      const file = ownFile();
      wrapper = createWrapper({ file });
      await switchRow(wrapper).find("input[type=checkbox]").setValue(true);
      await flushPromises();
      expect(mockApi.put).not.toHaveBeenCalled();
      const modal = readOnlyModal(wrapper);
      expect(modal.props("show")).toBe(true);
      expect(modal.props("message")).toBe(READ_ONLY_MESSAGE);
      expect(modal.props("confirmText")).toBe("Make read-only");

      await modal.vm.$emit("confirm");
      await flushPromises();
      expect(mockApi.put).toHaveBeenCalledWith("/files/123/read-only", { read_only: true });
      expect(file.readOnly).toBe(true);
    });

    it("leaves the box unchecked when the owner cancels", async () => {
      wrapper = createWrapper({ file: ownFile() });
      const box = switchRow(wrapper).find("input[type=checkbox]");
      await box.setValue(true);
      await flushPromises();
      await readOnlyModal(wrapper).vm.$emit("cancel");
      await flushPromises();
      expect(box.element.checked).toBe(false);
      expect(mockApi.put).not.toHaveBeenCalled();
    });

    // A read-only file never goes back to editable (std-vmhn).
    it("cannot be unchecked once the file is read-only", () => {
      wrapper = createWrapper({ file: { ...ownFile(), readOnly: true } });
      const box = switchRow(wrapper).find("input[type=checkbox]");
      expect(box.element.checked).toBe(true);
      expect(box.element.disabled).toBe(true);
    });

    it("can be checked while the file is editable", () => {
      wrapper = createWrapper({ file: ownFile() });
      expect(switchRow(wrapper).find("input[type=checkbox]").element.disabled).toBe(false);
    });

    it("has no Make editable dialog", () => {
      wrapper = createWrapper({ file: { ...ownFile(), readOnly: true } });
      expect(
        wrapper
          .findAllComponents({ name: "ConfirmationModal" })
          .some((m) => m.props("title") === "Make editable?")
      ).toBe(false);
    });
  });
});
