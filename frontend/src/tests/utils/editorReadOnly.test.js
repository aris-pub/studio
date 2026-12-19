import { describe, it, expect } from "vitest";
import { editorIsReadOnly } from "@/utils/editorReadOnly.js";

describe("editorIsReadOnly", () => {
  it("is read-only for a read-only file", () => {
    expect(editorIsReadOnly({ role: "OWNER", readOnly: true }, false)).toBe(true);
  });

  it("is read-only for a commenter", () => {
    expect(editorIsReadOnly({ role: "COMMENTER", readOnly: false }, false)).toBe(true);
  });

  it("is read-only on a phone", () => {
    expect(editorIsReadOnly({ role: "OWNER", readOnly: false }, true)).toBe(true);
  });

  it("is editable for an owner or editor of an editable file on a desktop", () => {
    expect(editorIsReadOnly({ role: "OWNER", readOnly: false }, false)).toBe(false);
    expect(editorIsReadOnly({ role: "EDITOR" }, false)).toBe(false);
    expect(editorIsReadOnly(null, false)).toBe(false);
  });
});
