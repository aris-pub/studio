import { describe, it, expect, beforeEach, vi } from "vitest";
import { ref, reactive, nextTick } from "vue";
import { mount } from "@vue/test-utils";
import SidebarMenu from "@/views/workspace/SidebarMenu.vue";
import ContextMenu from "@/components/navigation/ContextMenu.vue";
import ContextMenuItem from "@/components/navigation/ContextMenuItem.vue";
import * as KSMod from "@/composables/useKeyboardShortcuts.js";

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// The phone bar: Home, the toggles, and "more", whose list opens the drawers.
describe("SidebarMenu on a phone", () => {
  let items;
  let drawerOpen;

  beforeEach(() => {
    vi.spyOn(KSMod, "useKeyboardShortcuts").mockImplementation(() => ({
      activate: vi.fn(),
      deactivate: vi.fn(),
    }));
    drawerOpen = ref(false);
    items = reactive([
      { name: "DockableEditor", icon: "Code", label: "source", state: false, type: "toggle" },
      { name: "DockableSearch", icon: "Search", label: "search", state: false, type: "toggle" },
      { name: "Separator", state: false },
      { name: "DrawerVersions", icon: "Versions", label: "versions", state: false, type: "drawer" },
      { name: "DrawerSettings", icon: "Settings", label: "settings", state: false, type: "drawer" },
      { name: "DrawerShare", icon: "Share", label: "share", state: false, type: "drawer" },
      { name: "DrawerFile", icon: "File", label: "file", state: false, type: "drawer" },
    ]);
  });

  const mountMenu = () =>
    mount(SidebarMenu, {
      props: { items },
      attachTo: document.body,
      global: {
        components: { ContextMenu, ContextMenuItem },
        provide: {
          drawerOpen,
          focusMode: ref(false),
          mobileMode: ref(true),
          xsMode: ref(false),
        },
        stubs: {
          ButtonToggle: {
            name: "ButtonToggle",
            template:
              '<button class="btn-toggle" :aria-pressed="String(modelValue)" @click="$emit(\'update:modelValue\', !modelValue)"></button>',
            props: ["modelValue", "icon", "buttonSize", "activeColor", "type"],
            emits: ["update:modelValue"],
          },
          Icon: true,
          Button: true,
          Separator: true,
          UserMenu: true,
        },
      },
    });

  const moreItem = (wrapper) =>
    wrapper.findAll(".sb-item").find((it) => it.find(".sb-item-label").text() === "more");

  it('labels the menu button "more"', () => {
    const wrapper = mountMenu();
    expect(moreItem(wrapper)).toBeTruthy();
    wrapper.unmount();
  });

  it("opens a list of the four drawers when more is tapped", async () => {
    const wrapper = mountMenu();
    await moreItem(wrapper).find("button").trigger("click");
    await nextTick();
    const captions = wrapper.findAll('[role="menuitem"]').map((it) => it.text());
    expect(captions).toEqual(["versions", "settings", "share", "file"]);
    expect(wrapper.find(".context-menu").classes()).toContain("context-menu--sheet");
    wrapper.unmount();
  });

  it("opens the drawer of the item that is tapped", async () => {
    const wrapper = mountMenu();
    await moreItem(wrapper).find("button").trigger("click");
    await nextTick();
    const settings = wrapper.findAll('[role="menuitem"]').find((it) => it.text() === "settings");
    await settings.trigger("click");
    await nextTick();
    expect(items.find((it) => it.name === "DrawerSettings").state).toBe(true);
    expect(drawerOpen.value).toBe(true);
    expect(wrapper.find(".context-menu").exists()).toBe(false);
    wrapper.unmount();
  });

  it("shows more as pressed while a drawer is open, and a tap on it closes the drawer", async () => {
    const wrapper = mountMenu();
    items.find((it) => it.name === "DrawerShare").state = true;
    await nextTick();
    const btn = moreItem(wrapper).find("button");
    expect(btn.attributes("aria-pressed")).toBe("true");
    await btn.trigger("click");
    await nextTick();
    expect(items.find((it) => it.name === "DrawerShare").state).toBe(false);
    expect(wrapper.find(".context-menu").exists()).toBe(false);
    wrapper.unmount();
  });
});
