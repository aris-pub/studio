import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mount } from "@vue/test-utils";

import FileSettings from "@/components/manuscript/FileSettings.vue";
import SegmentedControl from "@/components/forms/SegmentedControl.vue";
import ThemeSwitch from "@/components/base/ThemeSwitch.vue";
import Icon from "@/components/base/Icon.vue";

// Icon looks names up in iconRegistry.js and draws a warning triangle for any
// name that is missing there, so these buttons must be mounted with the real
// SegmentedControl, ThemeSwitch and Icon to catch a missing registry entry.
describe("FileSettings.vue - option button icons", () => {
  let originalMatchMedia;

  beforeAll(() => {
    originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  afterAll(() => {
    window.matchMedia = originalMatchMedia;
  });

  const mountFileSettings = () =>
    mount(FileSettings, {
      props: { modelValue: {}, header: false },
      global: {
        provide: { mobileMode: false },
        components: { SegmentedControl, ThemeSwitch, Icon },
        stubs: {
          Pane: { template: "<div><slot /></div>" },
          Section: {
            template: '<div><slot name="title" /><slot name="content" /></div>',
          },
          Button: { template: "<button />" },
          ColorPicker: { template: "<div />" },
          Tooltip: true,
        },
      },
    });

  it("draws no fallback warning icon", () => {
    const wrapper = mountFileSettings();
    expect(wrapper.findAll(".icon-error-fallback")).toHaveLength(0);
  });

  it("draws the intended icon on each Theme, Size, Density and Width button", () => {
    const wrapper = mountFileSettings();
    const drawn = wrapper
      .findAll(".sc-item")
      .filter((button) => button.find("svg.sc-icon").exists())
      .map((button) => {
        const tablerClass = button
          .find("svg.sc-icon")
          .classes()
          .find((c) => c.startsWith("tabler-icon-"));
        return [button.find(".sc-label").text(), tablerClass.replace("tabler-icon-", "")];
      });

    expect(drawn).toEqual([
      ["Light", "sun"],
      ["System", "sun-moon"],
      ["Dark", "moon"],
      ["small", "text-decrease"],
      ["normal", "letter-a"],
      ["large", "text-increase"],
      ["tight", "baseline-density-small"],
      ["normal", "baseline-density-medium"],
      ["roomy", "baseline-density-large"],
      ["narrow", "viewport-narrow"],
      ["normal", "crop-1-1"],
      ["wide", "viewport-wide"],
    ]);
  });
});
