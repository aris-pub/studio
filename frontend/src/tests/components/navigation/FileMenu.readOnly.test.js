import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import FileMenu from "@/components/navigation/FileMenu.vue";

function mountMenu(props) {
  return mount(FileMenu, {
    props: { mode: "ButtonRow", ...props },
    global: {
      provide: { mobileMode: ref(false) },
      stubs: {
        Button: {
          name: "Button",
          props: ["icon", "caption", "kind", "size", "textFloat"],
          emits: ["click"],
          template:
            '<button :data-icon="icon" @click="$emit(\'click\', $event)">{{ caption }}</button>',
        },
        Separator: { template: "<hr />" },
      },
    },
  });
}

const item = (w) => w.find('[data-testid="file-menu-read-only"]');

describe("FileMenu read-only item", () => {
  it("is not there for someone who is not the owner", () => {
    expect(item(mountMenu({ canSetReadOnly: false })).exists()).toBe(false);
  });

  it("offers Make read-only, with pencil-off, on an editable file", () => {
    const i = item(mountMenu({ canSetReadOnly: true, readOnly: false }));
    expect(i.text()).toBe("Make read-only");
    expect(i.attributes("data-icon")).toBe("PencilOff");
  });

  it("offers Make editable, with pencil, on a read-only file", () => {
    const i = item(mountMenu({ canSetReadOnly: true, readOnly: true }));
    expect(i.text()).toBe("Make editable");
    expect(i.attributes("data-icon")).toBe("Pencil");
  });

  it("sits between Duplicate and Delete", () => {
    const w = mountMenu({ canSetReadOnly: true });
    const ids = w.findAll("[data-testid]").map((e) => e.attributes("data-testid"));
    const at = (id) => ids.indexOf(id);
    expect(at("file-menu-read-only")).toBe(at("file-menu-duplicate") + 1);
    expect(at("file-menu-delete")).toBe(at("file-menu-read-only") + 1);
  });

  it("asks for the opposite of the current state", async () => {
    const editable = mountMenu({ canSetReadOnly: true, readOnly: false });
    await item(editable).trigger("click");
    expect(editable.emitted("set-read-only")).toEqual([[true]]);

    const readOnly = mountMenu({ canSetReadOnly: true, readOnly: true });
    await item(readOnly).trigger("click");
    expect(readOnly.emitted("set-read-only")).toEqual([[false]]);
  });
});
