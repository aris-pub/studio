<script setup>
  import { ref, shallowRef, computed, inject, provide } from "vue";
  import { useKeyboardShortcuts } from "@/composables/useKeyboardShortcuts.js";
  import EditorTopbar from "./EditorTopbar.vue";
  import EditorToolbar from "./EditorToolbar.vue";
  import EditorStatusBar from "./EditorStatusBar.vue";
  import EditorCodeMirror from "./EditorCodeMirror.vue";
  import EditorFiles from "./EditorFiles.vue";
  import { IconLock, IconPencilOff } from "@/components/base/iconRegistry.js";

  const props = defineProps({});
  const file = defineModel({ type: Object, required: true });

  // Editor topbar state
  const tabIndex = ref(0);

  const api = inject("api");
  const showVersion = inject("showVersion");
  const mobileMode = inject("mobileMode", ref(false));
  const ytext = inject("ytext", shallowRef(null));
  const fileReadOnly = computed(() => !!file.value?.readOnly);
  const showBanner = computed(() => mobileMode.value || fileReadOnly.value);

  // Compile: render the current Y.js source
  const isCompiling = ref(false);
  let lastCompileTime = 0;
  let debouncedCompileTimer = null;

  const doCompile = async () => {
    isCompiling.value = true;
    // Counted from the start, so that edits made while a compile runs wait
    // for the debounce instead of starting more compiles.
    lastCompileTime = Date.now();
    try {
      let source = "";
      if (ytext.value) {
        source = ytext.value.toString();
      }
      const response = await api.post("render/private", {
        source,
        file_id: file.value.id,
      });
      await showVersion(response.data);
    } finally {
      isCompiling.value = false;
    }
  };

  // Global debounced compile — at most once every 2s regardless of trigger.
  // Manual button press bypasses debounce.
  const compile = (immediate = false) => {
    if (debouncedCompileTimer) {
      clearTimeout(debouncedCompileTimer);
      debouncedCompileTimer = null;
    }
    if (immediate) {
      return doCompile();
    }
    const elapsed = Date.now() - lastCompileTime;
    const delay = Math.max(0, 500 - elapsed);
    debouncedCompileTimer = setTimeout(() => {
      debouncedCompileTimer = null;
      doCompile();
    }, delay);
  };

  // CodeMirror view — provided by Canvas.vue, written by EditorCodeMirror
  const cmView = inject("cmView", shallowRef(null));
  const cursorPos = ref(0);
  provide("cmView", cmView);
  provide("cursorPos", cursorPos);

  // True persistence state (std-wmjv): "saved" | "saving" | "not-saving".
  // Reflects whether the backend actually committed to the DB, not just the relay.
  // The editor writes it; collab connection/sync/retry state is owned by the view
  // (useCollabSession) and injected by the status bar directly (std-hvgpnr).
  const saveState = ref("saved");
  const lspClient = inject("lspClient", shallowRef(null));
  const documentUri = inject("documentUri", ref(""));
  provide("saveState", saveState);
  provide("lspClient", lspClient);
  provide("documentUri", documentUri);

  // Provide compile and state to child components
  provide("compile", compile);
  provide("isCompiling", isCompiling);

  // File asset upload
  const isTextMimeType = (mimeType) => {
    return (
      mimeType.startsWith("text/") ||
      mimeType === "application/javascript" ||
      mimeType === "application/json" ||
      mimeType === "application/xml" ||
      mimeType === "text/html" ||
      mimeType === "text/css" ||
      mimeType === "text/plain"
    );
  };

  const fileToBase64 = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        // Remove the data:mime/type;base64, prefix
        const base64 = reader.result.split(",")[1];
        resolve(base64);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const fileToText = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsText(file);
      reader.onload = () => {
        resolve(reader.result);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const onUpload = async (asset) => {
    console.log("upload", asset);

    try {
      const isText = isTextMimeType(asset.type);
      let content;
      let contentEncoding;

      if (isText) {
        content = await fileToText(asset);
        contentEncoding = "plain";
      } else {
        content = await fileToBase64(asset);
        contentEncoding = "base64";
      }

      const payload = {
        filename: asset.name,
        mime_type: asset.type,
        content: content,
        content_encoding: contentEncoding,
        file_id: file.value.id,
      };

      const response = await api.post("/assets", payload);
      const result = response.data;
      console.log("File uploaded successfully:", result);
      await compile();
    } catch (error) {
      console.error("Error uploading asset:", error);
    }
  };

  // Manual compile bypasses debounce
  const onCompile = () => compile(true);

  // Cursor-to-preview navigation
  const navigateToPreview = inject("navigateToPreview", null);
  const onSyncToPreview = () => navigateToPreview?.();

  // Keys — Cmd+S triggers compile immediately
  const onSaveShortcut = () => compile(true);
  useKeyboardShortcuts({
    s: onSaveShortcut,
  });
</script>

<template>
  <div class="editor">
    <EditorTopbar
      v-model="tabIndex"
      :can-compile="!fileReadOnly"
      @compile="onCompile"
      @upload="onUpload"
      @sync-to-preview="onSyncToPreview"
    />
    <div class="content">
      <EditorToolbar v-if="tabIndex === 0 && !showBanner" />
      <div v-if="showBanner && tabIndex === 0" class="mobile-readonly-banner">
        <template v-if="fileReadOnly">
          <IconPencilOff :size="14" aria-hidden="true" />
          Read-only
        </template>
        <template v-else>
          <IconLock :size="14" aria-hidden="true" />
          Read-only on mobile
        </template>
      </div>
      <EditorCodeMirror v-if="tabIndex === 0" v-model="file" />
      <EditorFiles v-if="tabIndex === 1" v-model="file" />
      <EditorStatusBar v-if="tabIndex === 0 && !showBanner" />
    </div>
  </div>
</template>

<style scoped>
  .editor {
    --toolbar-height: 40px;
    display: flex;
    flex-direction: column;
    height: 100%;
    background-color: var(--surface-page);
    z-index: 1;
  }

  .content {
    height: calc(100% - 16px);
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: var(--border-extrathin) solid var(--border-primary);
    border-radius: 0 8px 8px 8px;
  }

  .mobile-readonly-banner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: var(--toolbar-height);
    padding: 0 12px;
    font-size: 13px;
    font-weight: var(--weight-medium, 500);
    color: var(--information-800, #075487);
    background-color: var(--surface-hint, #bae3fd);
    border-bottom: var(--border-extrathin) solid var(--information-300, #7dcdfc);
  }
</style>
