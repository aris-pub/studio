import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { useReadOnlySwitch } from "@/composables/useReadOnlySwitch.js";
import { toast } from "@/utils/toast.js";

vi.mock("@/utils/toast.js", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

function setup({ readOnly = false, count = 0 } = {}) {
  const file = ref({ id: 9, readOnly });
  const api = {
    put: vi.fn(async (_url, body) => ({ data: { id: 9, read_only: body.read_only } })),
    get: vi.fn(async () => ({ data: { count } })),
  };
  return { file, api, ...useReadOnlySwitch(file, api) };
}

describe("useReadOnlySwitch", () => {
  beforeEach(() => vi.clearAllMocks());

  it("makes a file read-only without asking", async () => {
    const s = setup();
    await s.setReadOnly(true);
    expect(s.api.put).toHaveBeenCalledWith("/files/9/read-only", { read_only: true });
    expect(s.file.value.readOnly).toBe(true);
    expect(s.showConfirm.value).toBe(false);
  });

  it("makes a file with no highlights editable without asking", async () => {
    const s = setup({ readOnly: true, count: 0 });
    await s.setReadOnly(false);
    expect(s.api.get).toHaveBeenCalledWith("/annotations/count", { params: { file_id: 9 } });
    expect(s.api.put).toHaveBeenCalledWith("/files/9/read-only", { read_only: false });
    expect(s.file.value.readOnly).toBe(false);
    expect(s.showConfirm.value).toBe(false);
  });

  it("asks first, with the count, when the file has highlights", async () => {
    const s = setup({ readOnly: true, count: 3 });
    await s.setReadOnly(false);
    expect(s.api.put).not.toHaveBeenCalled();
    expect(s.showConfirm.value).toBe(true);
    expect(s.confirmMessage.value).toBe(
      "This file has 3 highlights. Making it editable deletes all of them, including other people's."
    );
  });

  it("says highlight, not highlights, for one", async () => {
    const s = setup({ readOnly: true, count: 1 });
    await s.setReadOnly(false);
    expect(s.confirmMessage.value).toBe(
      "This file has 1 highlight. Making it editable deletes it."
    );
  });

  it("switches after the owner confirms", async () => {
    const s = setup({ readOnly: true, count: 3 });
    await s.setReadOnly(false);
    await s.confirm();
    expect(s.api.put).toHaveBeenCalledWith("/files/9/read-only", { read_only: false });
    expect(s.file.value.readOnly).toBe(false);
    expect(s.showConfirm.value).toBe(false);
  });

  it("changes nothing when the owner cancels", async () => {
    const s = setup({ readOnly: true, count: 3 });
    await s.setReadOnly(false);
    s.cancel();
    expect(s.api.put).not.toHaveBeenCalled();
    expect(s.file.value.readOnly).toBe(true);
    expect(s.showConfirm.value).toBe(false);
  });

  it("tells the owner when the switch fails", async () => {
    const s = setup();
    s.api.put.mockRejectedValueOnce(new Error("down"));
    await s.setReadOnly(true);
    expect(s.file.value.readOnly).toBe(false);
    expect(toast.error).toHaveBeenCalled();
  });
});
