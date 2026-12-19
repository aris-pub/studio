import { ref, computed } from "vue";
import { File } from "@/models/File.js";
import { toast } from "@/utils/toast.js";

/**
 * The owner's switch between read-only and editable. Making a file read-only
 * happens at once. Making it editable deletes every highlight on the file, so
 * when there are highlights the owner is asked first, with their number.
 *
 * @param {import("vue").Ref<Object>} file - The file
 * @param {Object} api - API instance
 */
export function useReadOnlySwitch(file, api) {
  const showConfirm = ref(false);
  const highlightCount = ref(0);

  const confirmMessage = computed(() =>
    highlightCount.value === 1
      ? "This file has 1 highlight. Making it editable deletes it."
      : `This file has ${highlightCount.value} highlights. Making it editable deletes all of them, including other people's.`
  );

  async function apply(readOnly) {
    try {
      await File.setReadOnly(file.value, readOnly, api);
    } catch (error) {
      console.error("Failed to change read-only:", error);
      toast.error("Couldn't change whether the file is read-only. Please try again.");
    }
  }

  async function setReadOnly(readOnly) {
    if (!file.value || readOnly === file.value.readOnly) return;
    if (readOnly) return apply(true);
    try {
      const { data } = await api.get("/annotations/count", { params: { file_id: file.value.id } });
      highlightCount.value = data.count;
    } catch (error) {
      console.error("Failed to count highlights:", error);
      toast.error("Couldn't change whether the file is read-only. Please try again.");
      return;
    }
    if (highlightCount.value === 0) return apply(false);
    showConfirm.value = true;
  }

  async function confirm() {
    showConfirm.value = false;
    await apply(false);
  }

  function cancel() {
    showConfirm.value = false;
  }

  return { showConfirm, confirmMessage, setReadOnly, confirm, cancel };
}
