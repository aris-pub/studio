import { describe, it, expect, vi } from "vitest";
import { File } from "@/models/File.js";

describe("File read-only", () => {
  it("reads read_only from the server data", () => {
    expect(new File({ id: 1, read_only: true }).readOnly).toBe(true);
    expect(new File({ id: 1 }).readOnly).toBe(false);
  });

  it("knows its owner by id or by role", () => {
    const user = { id: 7 };
    expect(File.isOwner(new File({ id: 1, owner_id: 7 }), user)).toBe(true);
    expect(File.isOwner(new File({ id: 1, owner_id: 8, role: "OWNER" }), user)).toBe(true);
    expect(File.isOwner(new File({ id: 1, owner_id: 8, role: "EDITOR" }), user)).toBe(false);
    expect(File.isOwner(null, user)).toBe(false);
  });

  it("switches read-only through the API and keeps the server's answer", async () => {
    const file = new File({ id: 5 });
    const api = { put: vi.fn().mockResolvedValue({ data: { id: 5, read_only: true } }) };
    await File.setReadOnly(file, true, api);
    expect(api.put).toHaveBeenCalledWith("/files/5/read-only", { read_only: true });
    expect(file.readOnly).toBe(true);
  });

  it("leaves the file as it was when the API call fails", async () => {
    const file = new File({ id: 5, read_only: true });
    const api = { put: vi.fn().mockRejectedValue(new Error("nope")) };
    await expect(File.setReadOnly(file, false, api)).rejects.toThrow("nope");
    expect(file.readOnly).toBe(true);
  });

  // The server refuses any save that carries source for a read-only file, so a
  // rename or a tag change must not send it.
  it("does not send the source when saving a read-only file", async () => {
    const file = new File({ id: 5, title: "T", source: "s", read_only: true });
    const api = { put: vi.fn().mockResolvedValue({}) };
    await File.save(file, api, { id: 1 });
    expect(api.put.mock.calls[0][1]).not.toHaveProperty("source");
  });

  it("still sends the source when saving an editable file", async () => {
    const file = new File({ id: 5, title: "T", source: "s" });
    const api = { put: vi.fn().mockResolvedValue({}) };
    await File.save(file, api, { id: 1 });
    expect(api.put.mock.calls[0][1].source).toBe("s");
  });

  // A duplicate needs the source of the original, read-only or not.
  it("keeps the source in toJSON, which duplicating uses", () => {
    const file = new File({ id: 5, title: "T", source: "s", read_only: true });
    expect(File.toJSON(file).source).toBe("s");
  });
});
