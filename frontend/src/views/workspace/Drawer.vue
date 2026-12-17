<script setup>
  import { ref, inject } from "vue";
  import useClosable from "@/composables/useClosable.js";
  import DrawerMargins from "./DrawerMargins.vue";
  import DrawerActivity from "./DrawerActivity.vue";
  import DrawerSettings from "./DrawerSettings.vue";
  import DrawerVersions from "./DrawerVersions.vue";
  import DrawerShare from "./DrawerShare.vue";
  import DrawerFile from "./DrawerFile.vue";

  const props = defineProps({ component: { type: String, required: true } });
  const active = inject("drawerOpen");
  const focusMode = inject("focusMode");
  const mobileMode = inject("mobileMode");
  useClosable({
    onClose: () => (active.value = false),
    closeOnOutsideClick: false,
  });
  const componentMap = {
    DrawerMargins: DrawerMargins,
    DrawerActivity: DrawerActivity,
    DrawerSettings: DrawerSettings,
    DrawerVersions: DrawerVersions,
    DrawerShare: DrawerShare,
    DrawerFile: DrawerFile,
  };
</script>

<template>
  <div class="drawer" :class="{ active, focus: focusMode, mobile: mobileMode }">
    <component :is="componentMap[component]" v-if="component" />
  </div>
</template>

<style scoped>
  .drawer {
    background: var(--surface-page);
    position: absolute;
    top: -8px;
    bottom: 24px;
    left: 64px;
    width: calc(var(--sidebar-width) - 8px);
    border-radius: 16px;
    box-shadow: var(--shadow-soft);
    overflow: hidden;
    opacity: 0;
    overflow-y: auto;
    transform: translateX(calc(-64px - var(--sidebar-width)));
    transition:
      transform 0.3s ease,
      opacity 0.3s ease;
  }

  .drawer.active {
    transform: translateX(0);
    opacity: 1;
  }

  .drawer.focus,
  .drawer.active.focus {
    opacity: 0 !important;
    transform: translateX(calc(-64px - var(--sidebar-width))) !important;
  }

  /* On a phone the drawer is a sheet just above the bottom bar (the
     sidebar wrapper), as tall as its content and at most 62% of the screen. */
  .drawer.mobile {
    top: auto;
    bottom: calc(100% + 8px);
    left: 8px;
    right: 8px;
    width: auto;
    max-height: 62vh;
    box-shadow: var(--shadow-strong), var(--shadow-soft);
    transform: translateY(16px);
    pointer-events: none;
  }

  .drawer.mobile.active {
    transform: none;
    pointer-events: auto;
  }

  :deep(.pane) {
    padding-top: 16px;
    overflow-y: auto;
    height: 100%;
  }

  :deep(.section) {
    width: 100%;
    background-color: var(--surface-page);
  }
</style>
