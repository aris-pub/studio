<script setup>
  import { inject, nextTick, onMounted, ref, useTemplateRef } from "vue";

  // RSM's Reading panel, the same one the RSM sidebar shows. The backend sends
  // its markup and RSM's static/reading.js makes its tiles work, so a choice
  // here sets the same <html> attribute and is saved under the same browser key
  // (rsm-reading) as on an RSM page. braiid.css styles it.
  const api = inject("api");
  const mobileMode = inject("mobileMode");
  const panelHtml = ref("");
  const host = useTemplateRef("host");

  onMounted(async () => {
    try {
      const response = await api.get("/reading-panel");
      panelHtml.value = response.data.html;
      await nextTick();
      const { wireReadingPanel } = await import(
        /* @vite-ignore */ `${api.defaults.baseURL}/static/reading.js`
      );
      wireReadingPanel(host.value.querySelector(".rail-reading"));
    } catch (error) {
      console.error("Failed to load the Reading panel", error);
    }
  });
</script>

<template>
  <Pane>
    <template #header>
      <IconFileText />
      <h3>Document Display</h3>
    </template>
    <div ref="host" class="reading-host" :class="{ mobile: mobileMode }" v-html="panelHtml" />
  </Pane>
</template>

<style scoped>
  /* RSM's phone sheet: each label beside its tiles, 44px tiles, and no Width
     row, since on a phone the text already fills the screen. */
  .reading-host.mobile :deep(.reading-row) {
    display: grid;
    grid-template-columns: 4.75rem minmax(0, 1fr);
    align-items: center;
    column-gap: 8px;
  }

  .reading-host.mobile :deep(.reading-opt) {
    width: 44px;
    height: 44px;
  }

  .reading-host.mobile :deep(.reading-row[data-control="measure"]) {
    display: none;
  }
</style>
