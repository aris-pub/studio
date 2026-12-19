import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { useReadOnlySwitch } from "@/composables/useReadOnlySwitch.js";
import { toast } from "@/utils/toast.js";

vi.mock("@/utils/toast.js", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

function setup({ readOnly = false } = {}) {
  const file = ref({ id: 9, readOnly });
  const api = {
    put: vi.fn(async (_url, body) => ({ data: { id: 9, read_only: body.read_only } })),
  };
  const fileStore = ref({ duplicateFile: vi.fn(async () => ({ id: 40 })) });
  const router = { push: vi.fn() };
  return { file, api, fileStore, router, ...useReadOnlySwitch(file, api, { fileStore, router }) };
}

// A read-only file never goes back to editable, so that no one loses their
// highlights. "Make editable" makes an editable copy without highlights and
// opens it (std-vmhn).
describe("useReadOnlySwitch", () => {
  beforeEach(() => vi.clearAllMocks());

  // Making a file read-only can't be undone, so the owner is asked first.
  it("asks before making a file read-only", async () => {
    const s = setup();
    await s.setReadOnly(true);
    expect(s.showConfirm.value).toBe(true);
    expect(s.api.put).not.toHaveBeenCalled();
  });

  it("makes the file read-only once the owner confirms", async () => {
    const s = setup();
    await s.setReadOnly(true);
    await s.confirm();
    expect(s.api.put).toHaveBeenCalledWith("/files/9/read-only", { read_only: true });
    expect(s.file.value.readOnly).toBe(true);
    expect(s.showConfirm.value).toBe(false);
  });

  it("changes nothing when the owner cancels", async () => {
    const s = setup();
    await s.setReadOnly(true);
    s.cancel();
    expect(s.api.put).not.toHaveBeenCalled();
    expect(s.file.value.readOnly).toBe(false);
    expect(s.showConfirm.value).toBe(false);
  });

  it("makes an editable copy of a read-only file and opens it", async () => {
    const s = setup({ readOnly: true });
    await s.setReadOnly(false);
    expect(s.fileStore.value.duplicateFile).toHaveBeenCalledWith(s.file.value, { editable: true });
    expect(s.router.push).toHaveBeenCalledWith("/file/40");
    expect(s.api.put).not.toHaveBeenCalled();
    expect(s.file.value.readOnly).toBe(true);
  });

  it("does nothing when the file is already in that state", async () => {
    const s = setup();
    await s.setReadOnly(false);
    expect(s.fileStore.value.duplicateFile).not.toHaveBeenCalled();
    expect(s.api.put).not.toHaveBeenCalled();
  });

  it("tells the owner when making a file read-only fails", async () => {
    const s = setup();
    s.api.put.mockRejectedValueOnce(new Error("down"));
    await s.setReadOnly(true);
    await s.confirm();
    expect(s.file.value.readOnly).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Couldn't make the file read-only. Please try again.");
  });

  it("tells the person when the editable copy fails", async () => {
    const s = setup({ readOnly: true });
    s.fileStore.value.duplicateFile.mockRejectedValueOnce(new Error("down"));
    await s.setReadOnly(false);
    expect(s.router.push).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Couldn't make an editable copy. Please try again.");
  });
});
