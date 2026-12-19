import { File } from "@/models/File.js";
import { toast } from "@/utils/toast.js";

/**
 * Making a file read-only, and "Make editable" on a read-only file.
 *
 * A read-only file never goes back to editable, so that no one loses their
 * highlights. "Make editable" makes an editable copy with no highlights and
 * opens it, and the original keeps everyone's highlights.
 *
 * @param {import("vue").Ref<Object>} file - The file
 * @param {Object} api - API instance
 * @param {Object} options
 * @param {import("vue").Ref<Object>} options.fileStore - File store, for the copy
 * @param {Object} options.router - Router, to open the copy
 */
export function useReadOnlySwitch(file, api, { fileStore, router }) {
  async function makeReadOnly() {
    try {
      await File.setReadOnly(file.value, true, api);
    } catch (error) {
      console.error("Failed to make the file read-only:", error);
      toast.error("Couldn't make the file read-only. Please try again.");
    }
  }

  async function makeEditableCopy() {
    let copy;
    try {
      copy = await fileStore.value.duplicateFile(file.value, { editable: true });
    } catch (error) {
      console.error("Failed to make an editable copy:", error);
      toast.error("Couldn't make an editable copy. Please try again.");
      return;
    }
    router.push(`/file/${copy.id}`);
  }

  async function setReadOnly(readOnly) {
    if (!file.value || readOnly === !!file.value.readOnly) return;
    return readOnly ? makeReadOnly() : makeEditableCopy();
  }

  return { setReadOnly };
}
