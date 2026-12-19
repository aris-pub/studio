<script setup>
  import {
    ref,
    watch,
    computed,
    inject,
    onBeforeMount,
    onBeforeUnmount,
    useTemplateRef,
  } from "vue";
  import { useStoredHighlights } from "@/composables/useStoredHighlights.js";
  import tooltipsterUrl from "tooltipster/dist/js/tooltipster.bundle.min.js?url";

  async function initializeTooltipster() {
    const jqueryModule = await import("jquery");
    window.$ = window.jQuery = jqueryModule.default;
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = tooltipsterUrl;
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  const tooltipsterReady = initializeTooltipster();

  const props = defineProps({
    htmlString: { type: String, required: true },
    keys: { type: Boolean, required: true },
    showFooter: { type: Boolean, default: false },
    // The element that scrolls the paper, for RSM's minimap.
    scroller: { type: Object, default: null },
    // Whether this is the open file's paper, whose reader highlights Studio stores.
    storedHighlights: { type: Boolean, default: false },
  });
  const emit = defineEmits(["mounted-at"]);

  const api = inject("api");
  const file = inject("file", ref(null));
  const highlights = useStoredHighlights(api, file);

  const onload = ref(null);
  let lastHtmlString = null;
  let executeRenderInProgress = false;
  let staticPath = null;

  onBeforeMount(async () => {
    const base = api.defaults.baseURL;
    staticPath = `${base}/static/`;

    try {
      await tooltipsterReady;
      const module = await import(/* @vite-ignore */ `${base}/static/onload.js`);
      onload.value = module.onload;
    } catch (error) {
      console.error(error);
    }
  });

  const selfRef = useTemplateRef("self-ref");
  const mountPointRef = useTemplateRef("mount-point-ref");

  // Expose mountPoint for external access (Canvas.vue, etc.)
  defineExpose({ mountPoint: computed(() => mountPointRef.value) });

  const executeRender = async () => {
    if (executeRenderInProgress) return;
    if (!selfRef.value || !props.htmlString || !onload.value) return;
    if (props.htmlString === lastHtmlString) return;

    executeRenderInProgress = true;
    lastHtmlString = props.htmlString;

    try {
      const mountPoint = mountPointRef.value;
      if (!mountPoint) {
        executeRenderInProgress = false;
        return;
      }

      // Every version of the paper is set up by RSM as on a fresh page.
      mountPoint.innerHTML = props.htmlString;
      const highlightOptions = props.storedHighlights ? await highlights.prepare(mountPoint) : {};
      await onload.value(mountPoint, {
        keys: props.keys,
        path: staticPath,
        scroller: props.scroller,
        ...highlightOptions,
      });

      mountPoint.querySelectorAll("mjx-container[tabindex]").forEach((el) => {
        el.removeAttribute("tabindex");
      });
      mountPoint.querySelectorAll(".hr a[href]").forEach((el) => {
        el.setAttribute("tabindex", "-1");
      });
    } catch (err) {
      console.error("Render error:", err);
    } finally {
      executeRenderInProgress = false;
    }
    // The watcher skips a change that arrives while a render is running, so
    // render the newest HTML now if it changed in the meantime.
    if (props.htmlString !== lastHtmlString) await executeRender();
  };

  watch([onload, () => selfRef.value, () => props.htmlString], executeRender);

  // RSM reads the highlights once, when it sets up the page, so the page is
  // set up again when another file opens or the owner switches read-only.
  watch([() => file.value?.id, () => file.value?.readOnly], () => {
    if (!props.storedHighlights) return;
    highlights.reset();
    lastHtmlString = null;
    executeRender();
  });

  watch(mountPointRef, (el, old) => {
    old?.removeEventListener("rsm:highlight", highlights.onEvent);
    if (props.storedHighlights) el?.addEventListener("rsm:highlight", highlights.onEvent);
  });
  onBeforeUnmount(() => {
    mountPointRef.value?.removeEventListener("rsm:highlight", highlights.onEvent);
  });
</script>

<template>
  <div ref="self-ref" class="rsm-manuscript">
    <div class="css-links">
      <link rel="stylesheet" :href="`${api.defaults.baseURL}/static/pseudocode.min.css`" />
    </div>

    <!-- Not .manuscriptwrapper: the RSM body brings its own main.manuscriptwrapper,
         and braiid.css would size and pad the two of them twice. -->
    <div ref="mount-point-ref" class="rsm-mount" />

    <div v-if="showFooter" class="middle-footer">
      <div class="footer-logo"><Logo type="small" /></div>
    </div>
  </div>
</template>

<style scoped>
  .rsm-manuscript {
    position: relative;
    background-color: var(--surface-page);
  }

  /* braiid.css lays the page out against the rsm-page container, which on an
     RSM page is the body. Here it is this element, so the text stays in the column. */
  .rsm-mount {
    container: rsm-page / inline-size;
    overflow: visible;
    margin: 0 !important;
    max-width: unset !important;
    padding-bottom: 48px !important;
    border-radius: 0px !important;
  }

  .rsm-mount :deep(section.level-1) {
    margin-block: 0px !important;
  }

  .footer-logo {
    display: flex;
    justify-content: center;
    padding-top: 48px;
    padding-bottom: 96px;
  }
</style>

<style>
  /* braiid.css styles the tooltip inside its base layer, and unlayered CSS beats
     every layer. In the vendor layer, as on an RSM page, tooltipster's default
     dark box loses to braiid.css. */
  @import "tooltipster/dist/css/tooltipster.bundle.min.css" layer(vendor);

  /* Sync navigation highlight — applied temporarily when jumping between panes */
  .aris-synctarget-highlight {
    outline: 2px solid var(--orange-300);
    outline-offset: 2px;
    border-radius: 3px;
    animation: synctarget-fade 2s ease-out forwards;
  }

  @keyframes synctarget-fade {
    0% {
      outline-color: var(--orange-300);
      background-color: color-mix(in srgb, var(--orange-200) 20%, transparent);
    }
    100% {
      outline-color: transparent;
      background-color: transparent;
    }
  }

  .cm-synctarget-line {
    background-color: color-mix(in srgb, var(--orange-200) 40%, transparent);
    animation: synctarget-fade-bg 2s ease-out forwards;
  }

  @keyframes synctarget-fade-bg {
    0% {
      background-color: color-mix(in srgb, var(--orange-200) 40%, transparent);
    }
    100% {
      background-color: transparent;
    }
  }

  .cm-synctarget-gutter {
    background-color: var(--orange-300) !important;
    color: white !important;
    animation: synctarget-fade-gutter 2s ease-out forwards;
  }

  @keyframes synctarget-fade-gutter {
    0% {
      background-color: var(--orange-300);
      color: white;
    }
    100% {
      background-color: transparent;
      color: inherit;
    }
  }
</style>
