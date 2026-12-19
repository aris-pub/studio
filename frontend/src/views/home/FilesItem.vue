<script setup>
  /**
   * FilesItem - Interactive file item component for displaying research manuscripts
   *
   * Renders an individual RSM manuscript as a list row with interactive features
   * including hover states, keyboard navigation, file menu actions, and visual
   * feedback for selection and focus states.
   *
   * @displayName FilesItem
   * @example
   * <FilesItem v-model="fileObject" />
   */

  import { ref, inject, watch, useTemplateRef, computed } from "vue";
  import { useRouter } from "vue-router";
  import { useKeyboardShortcuts } from "@/composables/useKeyboardShortcuts.js";
  import { File } from "@/models/File.js";
  import { downloadBlob } from "@/utils/download.js";
  import Date from "./FilesItemDate.vue";
  import FilesItemCollaborators from "./FilesItemCollaborators.vue";
  import FilesItemRole from "./FilesItemRole.vue";
  import ConfirmationModal from "@/components/ConfirmationModal.vue";
  import { IconPencilOff } from "@/components/base/iconRegistry.js";
  import { useReadOnlySwitch } from "@/composables/useReadOnlySwitch.js";
  import { toast } from "@/utils/toast.js";

  const file = defineModel({ type: Object, required: true });
  const api = inject("api");
  const user = inject("user");

  /**
   * File object containing manuscript data and state (already defined above)
   * @example { id: "123", title: "Paper", selected: false, focused: false, tags: [] }
   */
  const fileStore = inject("fileStore");
  const xsMode = inject("xsMode");
  const mobileMode = inject("mobileMode");

  // State
  const hovered = ref(false);
  const router = useRouter();
  const showDeleteModal = ref(false);

  // Breakpoints
  const shouldShowColumn = inject("shouldShowColumn");

  // File menu callbacks
  const open = () => File.openFile(file.value, router);
  const menuRef = useTemplateRef("menu-ref");
  const fileTitleRef = useTemplateRef("file-title-ref");
  const onRename = () => fileTitleRef.value?.startEditing();
  const onDuplicate = async () => {
    try {
      await fileStore.value.duplicateFile(file.value);
    } catch (error) {
      console.error("Duplicate failed:", error);
      toast.error("Couldn't duplicate the file. Please try again.");
    }
  };
  const onDelete = () => {
    if (!file.value) return;
    showDeleteModal.value = true;
  };
  const onDownload = async () => {
    if (!file.value?.id) return;

    try {
      const title = file.value.title || "manuscript";
      const filename = title.replace(/[<>:"/\\|?*]/g, "_") + ".html";

      const response = await api.post(
        `/files/${file.value.id}/download`,
        {},
        { responseType: "blob" }
      );

      const blob = new Blob([response.data], { type: "text/html" });
      downloadBlob(blob, filename);
    } catch (error) {
      console.error("Download failed:", error);
    }
  };

  const onDownloadPdf = async () => {
    if (!file.value?.id) return;

    try {
      const title = file.value.title || "manuscript";
      const filename = title.replace(/[<>:"/\\|?*]/g, "_") + ".pdf";

      const response = await api.post(
        `/files/${file.value.id}/download/pdf`,
        {},
        { responseType: "blob", timeout: 120000 }
      );

      const blob = new Blob([response.data], { type: "application/pdf" });
      downloadBlob(blob, filename);
    } catch (error) {
      console.error("PDF download failed:", error);
    }
  };

  // Confirmation modal handlers
  const handleDeleteConfirm = async () => {
    if (!showDeleteModal.value) return; // race condition protection

    try {
      const success = await fileStore.value.deleteFile(file.value);
      if (success) showDeleteModal.value = false;
    } catch (error) {
      // Keep modal open on error
      console.error("Failed to delete file:", error);
    }
  };
  const handleDeleteClose = () => (showDeleteModal.value = false);

  const isOwner = computed(() => File.isOwner(file.value, user.value));
  const {
    setReadOnly: onSetReadOnly,
    showConfirm: showReadOnlyModal,
    confirmMessage: readOnlyMessage,
    confirm: handleReadOnlyConfirm,
    cancel: handleReadOnlyCancel,
  } = useReadOnlySwitch(file, api, { fileStore, router });

  // Generate confirmation message with file name
  const deleteMessage = computed(() => {
    const fileName = file.value?.title || "this file";
    return `Are you sure you want to delete "${fileName}"? This action cannot be undone.`;
  });

  // Keyboard shortcuts - activated when file is focused
  const { activate, deactivate } = useKeyboardShortcuts(
    {
      ".": { fn: () => menuRef.value?.toggle(), description: "open file menu" },
      enter: open,
      " ": { fn: open, description: "open file" },
    },
    false,
    "When a file item is selected"
  );

  // When keyboard nav is active (some file is focused), only the focused file
  // gets the current highlight. Otherwise fall back to the selected file.
  const keyboardNavActive = computed(
    () => fileStore?.value?.files?.some((f) => f.focused) ?? false
  );
  const isCurrent = computed(() => {
    if (file.value?.focused) return true;
    if (keyboardNavActive.value) return false;
    return !!file.value?.selected;
  });

  // When keyboard nav activates, clear any lingering hover highlight
  watch(keyboardNavActive, (active) => {
    if (active) hovered.value = false;
  });

  // Watch file focus state to enable/disable keyboard shortcuts
  watch(
    () => file.value?.focused,
    (newVal) => (newVal ? activate() : deactivate())
  );
</script>

<template>
  <!--
    Main file item container with interactive states and accessibility support.
    Supports both list and card display modes with hover, focus, and selection states.

    @example
    // The component automatically applies appropriate CSS classes based on props and state:
    // - .list or .cards based on mode prop
    // - .current when file is focused or selected
    // - .hovered during mouse hover
  -->
  <div
    class="item"
    role="option"
    tabindex="0"
    :aria-selected="isCurrent"
    :data-testid="`file-item-${file?.id || 'unknown'}`"
    :class="{
      current: isCurrent,
      hovered: hovered,
      mobile: mobileMode,
    }"
    @mouseenter="hovered = !keyboardNavActive"
    @mouseleave="hovered = false"
    @click="open"
  >
    <template v-if="!!file">
      <div class="title-cell" :class="{ unseen: file.unseen }">
        <FileTitle ref="file-title-ref" :file="file" />
        <FilesItemRole :role="file.role" />
        <span
          v-if="file.readOnly"
          class="read-only-icon"
          data-testid="read-only-icon"
          role="img"
          aria-label="Read-only"
        >
          <IconPencilOff :size="16" aria-hidden="true" />
        </span>
      </div>

      <template v-if="!xsMode">
        <TagRow :file="file" />
        <div class="spacer"></div>
        <FilesItemCollaborators :file="file" />
      </template>

      <!-- File modification date -->
      <Date :file="file" />

      <!--
          File action menu (hidden when file is selected to prevent interference with selection UI)
          Emits rename, duplicate, and delete events handled by parent callbacks
        -->
      <FileMenu
        ref="menu-ref"
        :read-only="!!file.readOnly"
        :can-set-read-only="isOwner"
        @set-read-only="onSetReadOnly"
        @rename="onRename"
        @duplicate="onDuplicate"
        @delete="onDelete"
        @download="onDownload"
        @download-pdf="onDownloadPdf"
      />

      <!-- Grid layout spacer to complete the row -->
      <span class="spacer"></span>
    </template>

    <!-- Delete confirmation modal -->
    <ConfirmationModal
      :show="showDeleteModal"
      title="Delete File?"
      :message="deleteMessage"
      confirm-text="Delete"
      cancel-text="Cancel"
      :file-data="file"
      @confirm="handleDeleteConfirm"
      @cancel="handleDeleteClose"
      @close="handleDeleteClose"
    />

    <ConfirmationModal
      :show="showReadOnlyModal"
      title="Make read-only?"
      :message="readOnlyMessage"
      confirm-text="Make read-only"
      cancel-text="Cancel"
      confirm-btn-class="primary"
      @confirm="handleReadOnlyConfirm"
      @cancel="handleReadOnlyCancel"
      @close="handleReadOnlyCancel"
    />
  </div>
</template>

<style scoped>
  .item {
    --border-width: var(--border-extrathin);
    position: relative;

    color: var(--extra-dark);
    overflow-y: clip;
    transition: var(--transition-bg-color);
    &:focus {
      outline: none;
    }

    &:focus-visible {
      outline: var(--border-med) solid var(--border-action);
      outline-offset: var(--border-extrathin);
    }
  }

  .item {
    & > * {
      height: 56px;
      padding-right: 8px;
      transition: background 0.15s ease-in-out;
      border-top: var(--border-width) solid transparent;
      border-bottom: var(--border-width) solid transparent;
      border-bottom-color: var(--border-primary);
      overflow-y: hidden;
    }

    &.hovered:not(.current) > * {
      background-color: var(--gray-75);
    }

    &.current > * {
      background-color: var(--gray-100);
    }

    & > *:first-child {
      padding-left: calc(16px - var(--border-med));
    }

    & > .dots {
      padding-inline: 0px;
    }

    & .title-cell {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow: hidden;
      position: relative;
      min-width: 0;
    }

    & .read-only-icon {
      display: inline-flex;
      color: var(--gray-500);
      flex-shrink: 0;
    }

    & .title-cell.unseen::before {
      content: "";
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background-color: var(--blue-400);
      flex-shrink: 0;
      transition: opacity 0.3s ease;
    }

    & .file-title {
      border-left: var(--border-med) solid transparent;
    }
  }

  .item :deep(.context-menu-trigger) {
    opacity: 0;
    transition: opacity 0.3s ease;
  }

  :is(.item:hover, .item.current, .item.hovered) :deep(.context-menu-trigger),
  .item.mobile :deep(.context-menu-trigger) {
    opacity: 1;
  }

  .item :deep(.context-menu-trigger:has(> .active)),
  .item :deep(.context-menu-trigger.active) {
    opacity: 1;
  }

  /* MultiSelectTags icon color behavior - dark on hover, current, or when menu is open */
  :is(.item:hover, .item.current, .item.hovered) :deep(.cm-btn svg),
  :deep(.cm-open .cm-btn svg) {
    color: var(--extra-dark);
  }
</style>
