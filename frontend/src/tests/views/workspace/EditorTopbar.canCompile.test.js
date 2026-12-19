import { describe, it, expect } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import EditorTopbar from "@/views/workspace/EditorTopbar.vue";

function mountTopbar(props = {}) {
  return mount(EditorTopbar, {
    props: { modelValue: 0, ...props },
    global: {
      provide: { focusMode: ref(false), file: ref({ id: 1, source: "" }) },
      stubs: {
        Tabs: { template: "<div><slot /></div>" },
        TabPage: { template: "<div />" },
        Button: { props: ["text", "icon"], template: "<button>{{ text }}</button>" },
        Tooltip: { template: "<span />" },
      },
    },
  });
}

describe("EditorTopbar Compile button", () => {
  it("is there by default", () => {
    expect(mountTopbar().find(".compile-btn").exists()).toBe(true);
  });

  it("is not there when the file cannot be compiled from the editor", () => {
    expect(mountTopbar({ canCompile: false }).find(".compile-btn").exists()).toBe(false);
  });
});
