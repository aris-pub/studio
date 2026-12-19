import { describe, it, expect, vi, afterEach } from "vitest";

const { retry } = vi.hoisted(() => ({ retry: vi.fn() }));
vi.mock("@/composables/useCollabSession", async () => {
  const { ref, shallowRef } = await import("vue");
  return {
    useCollabSession: () => ({
      ydoc: shallowRef(null),
      ytext: shallowRef(null),
      awareness: shallowRef(null),
      provider: shallowRef(null),
      isConnected: ref(false),
      isSynced: ref(false),
      collabStartFailed: ref(false),
      retry,
      roomName: ref(""),
    }),
  };
});
vi.mock("vue-router", () => ({
  useRoute: () => ({ params: { file_id: "42" } }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/composables/useKeyboardShortcuts.js", () => ({ useKeyboardShortcuts: vi.fn() }));

import { reactive, ref, nextTick } from "vue";
import { mount } from "@vue/test-utils";
import WorkspaceView from "@/views/workspace/View.vue";

afterEach(() => retry.mockClear());

function mountView(file) {
  return mount(WorkspaceView, {
    global: {
      provide: {
        fileStore: ref({ files: { 42: file } }),
        api: { post: vi.fn() },
        mobileMode: ref(false),
        user: ref({ id: 1 }),
      },
      stubs: { Sidebar: { template: "<div />" }, Canvas: { template: "<div />" } },
    },
  });
}

// The collaboration token carries a role, and a read-only file gets one that
// cannot write, so the editor connects again with a new token after a switch.
describe("WorkspaceView after a read-only switch", () => {
  it("reconnects the editor when the file becomes editable", async () => {
    const file = reactive({ id: 42, readOnly: true });
    mountView(file);
    await nextTick();
    expect(retry).not.toHaveBeenCalled();
    file.readOnly = false;
    await nextTick();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("reconnects the editor when the file becomes read-only", async () => {
    const file = reactive({ id: 42, readOnly: false });
    mountView(file);
    await nextTick();
    file.readOnly = true;
    await nextTick();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
