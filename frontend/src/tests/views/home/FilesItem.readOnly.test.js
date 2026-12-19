import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { ref, reactive } from "vue";
import FilesItem from "@/views/home/FilesItem.vue";

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const FileMenuStub = {
  name: "FileMenu",
  props: ["readOnly", "canSetReadOnly"],
  emits: ["set-read-only"],
  template: '<div data-testid="file-menu-stub" />',
};

function mountItem(fileData, api) {
  const file = reactive({ id: 4, title: "Degree-similar graphs", tags: [], ...fileData });
  const wrapper = mount(FilesItem, {
    props: { modelValue: file },
    global: {
      provide: {
        api,
        user: ref({ id: 1 }),
        fileStore: ref({ files: [file], createFile: vi.fn(), deleteFile: vi.fn() }),
        xsMode: ref(false),
        mobileMode: ref(false),
        shouldShowColumn: vi.fn(() => true),
      },
      stubs: {
        FileMenu: FileMenuStub,
        FileTitle: {
          props: ["file"],
          template: '<div data-testid="file-title">{{ file.title }}</div>',
        },
        TagRow: { template: "<div />" },
        FilesItemCollaborators: { template: "<div />" },
        FilesItemRole: { template: "<span />" },
        Date: { template: "<div />" },
        ConfirmationModal: {
          name: "ConfirmationModal",
          props: ["show", "title", "message", "confirmText", "cancelText", "fileData"],
          emits: ["confirm", "cancel", "close"],
          template: "<div />",
        },
      },
    },
  });
  return { wrapper, file };
}

describe("FilesItem read-only", () => {
  let api;
  beforeEach(() => {
    api = {
      put: vi.fn(async (_url, body) => ({ data: { id: 4, read_only: body.read_only } })),
      get: vi.fn(async () => ({ data: { count: 0 } })),
      post: vi.fn(),
    };
  });

  it("shows a pencil-off icon after the title of a read-only file", () => {
    const { wrapper } = mountItem({ readOnly: true }, api);
    const icon = wrapper.find('.title-cell [data-testid="read-only-icon"]');
    expect(icon.exists()).toBe(true);
    expect(icon.find("svg").classes()).toContain("tabler-icon-pencil-off");
    expect(icon.attributes("aria-label")).toBe("Read-only");
  });

  it("shows no icon for an editable file", () => {
    const { wrapper } = mountItem({ readOnly: false }, api);
    expect(wrapper.find('[data-testid="read-only-icon"]').exists()).toBe(false);
  });

  it("lets only the owner switch from the menu", () => {
    const own = mountItem({ ownerId: 1, readOnly: true }, api).wrapper;
    expect(own.findComponent(FileMenuStub).props("canSetReadOnly")).toBe(true);
    expect(own.findComponent(FileMenuStub).props("readOnly")).toBe(true);

    const shared = mountItem({ ownerId: 2, role: "EDITOR" }, api).wrapper;
    expect(shared.findComponent(FileMenuStub).props("canSetReadOnly")).toBe(false);
  });

  it("makes the file read-only from the menu", async () => {
    const { wrapper, file } = mountItem({ ownerId: 1, readOnly: false }, api);
    wrapper.findComponent(FileMenuStub).vm.$emit("set-read-only", true);
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/files/4/read-only", { read_only: true });
    expect(file.readOnly).toBe(true);
  });

  it("asks with the count before making a file with highlights editable", async () => {
    api.get.mockResolvedValue({ data: { count: 5 } });
    const { wrapper, file } = mountItem({ ownerId: 1, readOnly: true }, api);
    wrapper.findComponent(FileMenuStub).vm.$emit("set-read-only", false);
    await flushPromises();
    const modal = wrapper
      .findAllComponents({ name: "ConfirmationModal" })
      .find((m) => m.props("title") === "Make editable?");
    expect(modal.props("show")).toBe(true);
    expect(modal.props("message")).toContain("5 highlights");
    expect(api.put).not.toHaveBeenCalled();

    modal.vm.$emit("confirm");
    await flushPromises();
    expect(file.readOnly).toBe(false);
  });
});
