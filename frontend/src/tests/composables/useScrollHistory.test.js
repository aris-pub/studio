import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { useTemplateRef } from "vue";
import { useScrollHistory } from "@/composables/useScrollHistory.js";

const ORIGIN = "http://localhost";
const PAPER = `${ORIGIN}/file/16`;

// jsdom has no Navigation API. This holds the list of history entries and the
// tests fire the events in the order that browsers do.
class FakeNavigation extends EventTarget {
  constructor(url) {
    super();
    this.entries = [{ key: "entry-0", url }];
    this.index = 0;
    this.keys = 1;
  }

  get currentEntry() {
    return this.entries[this.index];
  }

  change(navigationType, move) {
    const from = this.currentEntry;
    move();
    this.dispatchEvent(Object.assign(new Event("currententrychange"), { navigationType, from }));
  }

  push(url) {
    this.change("push", () => {
      this.entries.splice(this.index + 1);
      this.entries.push({ key: `entry-${this.keys++}`, url });
      this.index += 1;
    });
  }

  traverse(delta) {
    this.change("traverse", () => (this.index += delta));
  }
}

const TestComponent = {
  template: '<div ref="scroller"></div>',
  setup() {
    useScrollHistory(useTemplateRef("scroller"));
  },
};

describe("useScrollHistory", () => {
  let navigation;
  let wrapper;
  let el;

  const scrollTo = (top) => {
    el.scrollTop = top;
    el.dispatchEvent(new Event("scroll"));
  };

  // A click on a reference. Chromium fires popstate and then moves the element
  // to the target. Firefox and WebKit move the element first.
  const jump = (hash, top, { moveFirst = false } = {}) => {
    navigation.push(PAPER + hash);
    if (moveFirst) el.scrollTop = top;
    window.dispatchEvent(new PopStateEvent("popstate"));
    scrollTo(top);
  };

  // Back or Forward. WebKit scrolls the element to the hash target of the entry
  // before popstate, the other browsers leave the element where it is.
  const traverse = (delta, { webkitMovesTo } = {}) => {
    navigation.traverse(delta);
    if (webkitMovesTo !== undefined) el.scrollTop = webkitMovesTo;
    window.dispatchEvent(new PopStateEvent("popstate"));
    el.dispatchEvent(new Event("scroll"));
  };
  const back = (options) => traverse(-1, options);
  const forward = (options) => traverse(1, options);

  beforeEach(() => {
    navigation = new FakeNavigation(PAPER);
    window.navigation = navigation;
    wrapper = mount(TestComponent, { attachTo: document.body });
    el = wrapper.element;
  });

  afterEach(() => {
    wrapper.unmount();
    delete window.navigation;
  });

  it("returns to the position before a jump on Back", () => {
    scrollTo(952);
    jump("#far", 25519);
    back();
    expect(el.scrollTop).toBe(952);
  });

  it("returns to the position before a jump when the browser moves the element first", () => {
    scrollTo(952);
    jump("#far", 25519, { moveFirst: true });
    back();
    expect(el.scrollTop).toBe(952);
  });

  it("returns to the position before a jump when its scroll event has not fired yet", () => {
    el.scrollTop = 952;
    jump("#far", 25519);
    back();
    expect(el.scrollTop).toBe(952);
  });

  it("returns to the top on Back when the reader had not scrolled", () => {
    jump("#far", 25519);
    back();
    expect(el.scrollTop).toBe(0);
  });

  it("returns to the place that the reader left on Forward", () => {
    scrollTo(952);
    jump("#far", 25519);
    scrollTo(25800);
    back();
    expect(el.scrollTop).toBe(952);
    forward();
    expect(el.scrollTop).toBe(25800);
  });

  it("goes back through two jumps one at a time", () => {
    scrollTo(952);
    jump("#far", 25519);
    scrollTo(26000);
    jump("#near", 400);
    back();
    expect(el.scrollTop).toBe(26000);
    back();
    expect(el.scrollTop).toBe(952);
  });

  it("returns to the place that the reader left after WebKit scrolls to the hash target", () => {
    scrollTo(952);
    jump("#far", 25519, { moveFirst: true });
    scrollTo(26000);
    jump("#near", 400, { moveFirst: true });
    back({ webkitMovesTo: 25519 });
    expect(el.scrollTop).toBe(26000);
  });

  it("lands on the target when the reader jumps to the same target again", () => {
    scrollTo(952);
    jump("#far", 25519, { moveFirst: true });
    scrollTo(26000);
    back();
    jump("#far", 25519, { moveFirst: true });
    expect(el.scrollTop).toBe(25519);
    back();
    expect(el.scrollTop).toBe(952);
  });

  it("leaves the element alone when Back goes to another page", () => {
    scrollTo(952);
    navigation.push(`${ORIGIN}/file/17`);
    scrollTo(300);
    back();
    expect(el.scrollTop).toBe(300);
  });

  it("stops when the component is unmounted", () => {
    scrollTo(952);
    jump("#far", 25519);
    wrapper.unmount();
    back();
    expect(el.scrollTop).toBe(25519);
    wrapper = mount(TestComponent);
  });

  it("does nothing in a browser without the Navigation API", () => {
    wrapper.unmount();
    delete window.navigation;
    wrapper = mount(TestComponent, { attachTo: document.body });
    el = wrapper.element;
    scrollTo(952);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(el.scrollTop).toBe(952);
  });
});
