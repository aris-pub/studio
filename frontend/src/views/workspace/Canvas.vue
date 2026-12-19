<script setup>
  import {
    ref,
    shallowRef,
    reactive,
    computed,
    watch,
    watchEffect,
    inject,
    isRef,
    provide,
    useTemplateRef,
    nextTick,
    onMounted,
    onUnmounted,
  } from "vue";
  import { useElementSize, useScroll } from "@vueuse/core";
  import { useRoute } from "vue-router";

  import { registerAsFallback } from "@/composables/useKeyboardShortcuts.js";
  import { useHeadInjection } from "@/composables/useHeadInjection.js";
  import { useSourcePreviewNav } from "@/composables/useSourcePreviewNav.js";
  import { useScrollHistory } from "@/composables/useScrollHistory.js";
  import { annotationsEnabled } from "@/config/features.js";
  import { IconMessageFilled } from "@/components/base/iconRegistry.js";
  import useClosable from "@/composables/useClosable.js";
  import ReaderTopbar from "./ReaderTopbar.vue";
  import Dock from "./Dock.vue";
  import Editor from "./Editor.vue";
  import ManuscriptPresence from "./ManuscriptPresence.vue";
  import TopbarSearch from "./TopbarSearch.vue";
  import DockableAnnotations from "./DockableAnnotations.vue";

  const props = defineProps({
    showEditor: { type: Boolean, default: false },
    showSearch: { type: Boolean, default: false },
  });
  const file = defineModel({ type: Object });
  defineOptions({ inheritAttrs: false });

  // Mount the manuscript
  const manuscriptRef = useTemplateRef("manuscript-ref");
  watch(
    () => manuscriptRef.value?.mountPoint,
    (newVal) => {
      if (!newVal) return;
      file.value.isMountedAt = newVal;
    },
    { immediate: true }
  );
  provide("manuscriptRef", manuscriptRef);

  // Shared awareness ref — provided by View.vue so Sidebar siblings (DrawerVersions) can
  // read presence too; EditorCodeMirror writes to it.
  const awareness = inject("awareness", shallowRef(null));
  provide("awareness", awareness);

  // Shared CodeMirror view — provided by View.vue, written by EditorCodeMirror
  const cmView = inject("cmView", shallowRef(null));

  // LSP client and document URI — EditorCodeMirror writes, used for source/preview navigation
  const lspClient = shallowRef(null);
  const documentUri = ref("");
  // awaitIndexReady(uri) — EditorCodeMirror writes it from useLSPClient; lets nav
  // wait for the LSP index to be ready before requesting positions.
  const awaitIndexReady = shallowRef(null);
  provide("lspClient", lspClient);
  provide("documentUri", documentUri);
  provide("awaitIndexReady", awaitIndexReady);

  // Search-matched annotation IDs and query — TopbarSearch writes, DockableAnnotations reads
  const searchMatchedAnnotationIds = shallowRef(new Set());
  const searchCurrentMarginaliaId = ref(null);
  const searchQueryForMarginalia = ref("");
  provide("searchMatchedAnnotationIds", searchMatchedAnnotationIds);
  provide("searchCurrentMarginaliaId", searchCurrentMarginaliaId);
  provide("searchQueryForMarginalia", searchQueryForMarginalia);

  // Expose some of the geometry
  const innerRef = useTemplateRef("inner-right-ref");
  const midColRef = useTemplateRef("middle-column-ref");
  const rgtColRef = useTemplateRef("right-column-ref");
  const mainDockRef = useTemplateRef("main-dock-ref");
  const overlayToggleRef = useTemplateRef("overlay-toggle-ref");
  const columnSizes = reactive({
    middle: { width: 0, height: 0 },
    right: { width: 0, height: 0 },
    inner: { width: 0, height: 0 },
  });
  const { width: midColW, height: midColH } = useElementSize(midColRef);
  const { width: rgtColW, height: rgtColH } = useElementSize(rgtColRef);
  // The manuscript column is as wide as RSM's Reading width, which the Width
  // tile in the settings drawer changes, so its width is measured.
  const { width: mainDockW } = useElementSize(mainDockRef);
  const { width: innerW, height: innerH } = useElementSize(innerRef);
  watchEffect(() => {
    columnSizes.middle.width = midColW.value;
    columnSizes.middle.height = midColH.value;
    columnSizes.right.width = rgtColW.value;
    columnSizes.right.height = rgtColH.value;
    columnSizes.inner.width = innerW.value;
    columnSizes.inner.height = innerH.value;
  });
  provide("columnSizes", columnSizes);

  // RSM's Back pill calls history.back(), and a browser restores only the scroll
  // position of the window on Back, not the position of this element.
  useScrollHistory(innerRef);

  const { y: yScroll } = useScroll(innerRef);
  const yScrollPercent = computed(
    () => (yScroll.value / (manuscriptRef.value?.$el.clientHeight ?? 1)) * 100
  );
  provide("yScroll", yScrollPercent);

  // File and file settings
  const api = inject("api");

  // Head injection composable
  const { injectHeadContent, processStructuredContent } = useHeadInjection(api);

  // Puts a version of the paper into the preview: the version loaded with the
  // file, and the version from each compile in the editor.
  const showVersion = async (data, cancelled = () => false) => {
    // RSM's prepaint.js is one of the head scripts and sets html.rsm-loading,
    // which hides the paper until RSM's setup is done. It has to run before the
    // paper is mounted, as on an RSM page. When it ran later, a paper that was
    // already shown was hidden again for 3 seconds.
    await injectHeadContent(data.head);
    if (cancelled() || !file.value) return;
    file.value.html = data.body;
    file.value._structuredProcessed = true;
    loadedFileId.value = file.value.id;
    await processStructuredContent(data, manuscriptRef);
  };
  provide("showVersion", showVersion);

  // The paper is mounted only after this view has loaded the HTML that the
  // preview shows, since RSM's full setup runs only for the first HTML that a
  // ManuscriptWrapper is given.
  const loadedFileId = ref(null);
  const contentLoaded = computed(() => !!file.value?.id && loadedFileId.value === file.value.id);

  watchEffect((onCleanup) => {
    if (!file.value || !file.value.id) return;

    // Skip if we already have HTML and structured content has been processed
    if (file.value.html && file.value._structuredProcessed) {
      loadedFileId.value = file.value.id;
      return;
    }

    let cancelled = false;
    const fetchContent = async () => {
      try {
        // Try structured format first for tooltip support
        const response = await api.get(`/files/${file.value.id}/content?format=structured`);
        if (!cancelled && file.value) {
          const data = response.data;

          // Check if we got a structured response
          if (data && typeof data === "object" && data.body) {
            await showVersion(data, () => cancelled);
          } else {
            // Fallback to plain HTML response
            file.value.html = data;
            file.value._structuredProcessed = false;
            loadedFileId.value = file.value.id;
          }
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Error fetching structured content, trying plain HTML:", error);
          // Fallback to plain HTML endpoint
          try {
            const fallbackResponse = await api.get(`/files/${file.value.id}/content`);
            if (!cancelled && file.value) {
              file.value.html = fallbackResponse.data;
              file.value._structuredProcessed = false;
              loadedFileId.value = file.value.id;
            }
          } catch (fallbackError) {
            if (!cancelled) {
              console.error("Error fetching HTML:", fallbackError);
              // Nothing newer arrived: show the HTML that the file already has.
              if (file.value) loadedFileId.value = file.value.id;
            }
          }
        }
      }
    };

    fetchContent();
    onCleanup(() => (cancelled = true));
  });

  // Scroll to hash target after manuscript renders (e.g. from home minimap click)
  const route = useRoute();
  watch(
    () => file.value?.html,
    async () => {
      const hash = route.hash;
      if (!hash) return;
      await nextTick();
      await nextTick();
      const id = hash.slice(1);
      const target = document.getElementById(id) || document.querySelector(`[data-nodeid="${id}"]`);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        history.replaceState(null, "", route.path);
      }
    }
  );

  // Progressive topbar reveal: height driven by scroll position, not a binary toggle.
  // As the title scrolls out of view, the topbar grows from 0→48px proportionally.
  const isMainTitleVisible = ref(true);
  const topbarHeight = ref(0);
  const manuscriptTitle = ref("");
  let mainTitleEl = null;

  watch(
    () => [file.value, manuscriptRef.value],
    async () => {
      if (!file.value || !manuscriptRef.value || !manuscriptRef.value.$el) return;

      mainTitleEl = manuscriptRef.value.$el.querySelector("section.level-1 > .heading.hr");
      if (!mainTitleEl) return;

      const h1 = mainTitleEl.querySelector("h1, h2, h3");
      manuscriptTitle.value = h1?.textContent?.trim() || file.value?.title || "";

      updateTopbarHeight();
    },
    { immediate: true }
  );

  const TOPBAR_MAX = 48;

  function updateTopbarHeight() {
    if (!mainTitleEl || !innerRef.value) return;

    const titleRect = mainTitleEl.getBoundingClientRect();
    const containerRect = innerRef.value.getBoundingClientRect();

    // How far the title's bottom is above the container's top edge
    const overshoot = containerRect.top - titleRect.bottom;

    // Clamp: 0 when title fully visible, 48 when title fully scrolled out
    const h = Math.min(TOPBAR_MAX, Math.max(0, overshoot));
    topbarHeight.value = h;
    isMainTitleVisible.value = h === 0;
  }

  const topbarFullyRevealed = computed(() => topbarHeight.value >= TOPBAR_MAX);
  const dockHeight = computed(() => (props.showSearch ? "auto" : topbarHeight.value + "px"));
  const mainDockTop = computed(() =>
    props.showSearch || topbarHeight.value > 0 ? "calc(var(--radius-lg) * -1)" : "0"
  );
  const topbarClipPath = computed(() =>
    topbarFullyRevealed.value ? "inset(0 -100px -1.125em -100px)" : "none"
  );
  const topbarGradientOpacity = computed(() => (topbarFullyRevealed.value ? 1 : 0));

  // Scroll-direction hysteresis
  const lastScrollTop = ref(0);
  const scrollingDown = ref(false);
  let scrollRafId = null;
  function onManuscriptScroll() {
    if (scrollRafId) return;
    scrollRafId = requestAnimationFrame(() => {
      scrollRafId = null;
      if (!innerRef.value) return;
      const st = innerRef.value.scrollTop;
      scrollingDown.value = st > lastScrollTop.value;
      lastScrollTop.value = st;
      updateTopbarHeight();
      updateSectionBreadcrumb();
    });
  }
  onMounted(() => {
    innerRef.value?.addEventListener("scroll", onManuscriptScroll, { passive: true });
  });
  onUnmounted(() => {
    innerRef.value?.removeEventListener("scroll", onManuscriptScroll);
    if (scrollRafId) cancelAnimationFrame(scrollRafId);
  });

  // Section breadcrumb: track the current visible section heading
  const currentSection = ref("");
  const activeSections = ref([]);
  function updateSectionBreadcrumb() {
    if (!manuscriptRef.value?.$el || !innerRef.value) return;
    const el = manuscriptRef.value.$el;
    const containerRect = innerRef.value.getBoundingClientRect();
    const threshold = containerRect.top + 60;

    // Collect all headings that have scrolled past, in DOM order.
    // Include abstract as a virtual section.
    const entries = [];

    const abstract = el.querySelector(".abstract");
    if (abstract) {
      const rect = abstract.getBoundingClientRect();
      if (rect.top <= threshold) {
        entries.push({ level: 2, text: "Abstract" });
      }
    }

    const sections = el.querySelectorAll("section[class*='level-']");
    for (const section of sections) {
      const heading = section.querySelector(
        ":scope > .heading.hr .hr-content-zone :is(h1,h2,h3,h4,h5,h6)"
      );
      if (!heading) continue;
      const rect = heading.getBoundingClientRect();
      if (rect.top <= threshold) {
        const levelClass = [...section.classList].find((c) => c.startsWith("level-"));
        const level = levelClass ? parseInt(levelClass.split("-")[1], 10) : 1;
        entries.push({ level, text: heading.textContent.trim() });
      }
    }

    // Walk entries in DOM order; when a heading at level N appears,
    // it invalidates all deeper entries from previous siblings.
    const stack = [];
    for (const entry of entries) {
      // Pop everything at this level or deeper
      while (stack.length && stack[stack.length - 1].level >= entry.level) {
        stack.pop();
      }
      stack.push(entry);
    }

    // Skip level 1 (the manuscript title) for breadcrumb display
    const crumbs = stack.filter((s) => s.level > 1).map((s) => s.text);
    activeSections.value = crumbs;
    // Show deepest section, or manuscript title if no section yet
    currentSection.value = crumbs.length ? crumbs[crumbs.length - 1] : manuscriptTitle.value;
  }
  watch(
    () => manuscriptRef.value,
    async (val) => {
      if (!val) return;
      await nextTick();
      updateSectionBreadcrumb();
    }
  );
  watch(
    () => file.value?.html,
    async () => {
      await nextTick();
      await nextTick();
      updateTopbarHeight();
      updateSectionBreadcrumb();
    }
  );

  // Keyboard shortcuts
  registerAsFallback(manuscriptRef);

  // Focus management for keyboard navigation
  onMounted(async () => {
    await nextTick();
    if (innerRef.value) {
      innerRef.value.setAttribute("tabindex", "-1");
      innerRef.value.focus();

      // Handle j/k/h/l keyboard navigation for the manuscript preview.
      // RSM's keyboard listeners attach to the mountPoint on first onload,
      // but the mountPoint is recreated on each compile. Instead of trying
      // to re-attach RSM's listeners, we handle navigation here on the
      // persistent scroll container.
      innerRef.value.addEventListener("keydown", (e) => {
        if (!["j", "k", "h", "l"].includes(e.key)) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;

        // Don't hijack typing in text inputs
        const tag = document.activeElement?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || document.activeElement?.isContentEditable)
          return;

        const focusable = Array.from(innerRef.value.querySelectorAll("[tabindex='0'].hr"));
        if (!focusable.length) return;

        const current = document.activeElement;
        const idx = focusable.indexOf(current);

        if (["j", "k"].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          if (idx === -1) {
            focusable[0].focus();
          } else {
            const next =
              e.key === "j"
                ? (idx + 1) % focusable.length
                : (idx - 1 + focusable.length) % focusable.length;
            focusable[next].focus();
            focusable[next].scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        }
      });
    }
  });

  // Source/preview navigation
  const { handlePreviewClick, navigateToPreview } = useSourcePreviewNav({
    lspClient,
    documentUri,
    cmView,
    manuscriptRef,
    awaitIndexReady,
  });
  provide("navigateToPreview", navigateToPreview);

  onMounted(() => {
    const container = innerRef.value;
    if (container) {
      container.addEventListener("click", handlePreviewClick);
    }
  });
  onUnmounted(() => {
    const container = innerRef.value;
    if (container) {
      container.removeEventListener("click", handlePreviewClick);
    }
  });

  // Responsiveness to viewport and various modes
  const mobileMode = inject("mobileMode");
  const focusMode = inject("focusMode");
  const drawerOpen = inject("drawerOpen");
  const annotations = inject("annotations", ref([]));
  const activeAnnotationId = inject("activeAnnotationId", ref(null));
  const hasAnnotations = computed(() => {
    if (!annotationsEnabled) return false;
    const list = isRef(annotations) ? annotations.value : annotations;
    return list && list.length > 0;
  });
  // Available width for annotation cards: space from manuscript right edge to container clip edge
  const rightColumnMaxWidth = computed(() => {
    const midW = columnSizes.middle.width;
    const manuscriptW = mainDockW.value || Math.min(720, midW);
    const spare = midW - manuscriptW;
    // When editor is open, manuscript is left-aligned so all spare space is on the right
    // When editor is closed, manuscript is centered so only half the spare is on the right
    const rightMargin = props.showEditor ? spare : spare / 2;
    return `${Math.max(rightMargin, 0)}px`;
  });
  const showAnnotationCards = computed(() => {
    const midW = columnSizes.middle.width;
    if (midW === 0) return true; // Not yet measured
    const manuscriptW = mainDockW.value || Math.min(720, midW);
    const spare = midW - manuscriptW;
    const rightMargin = props.showEditor ? spare : spare / 2;
    return rightMargin >= 192;
  });

  // With the editor closed and no comments, the preview has no card, and RSM's
  // own layout covers the whole preview. Comments sit right of the card, so
  // with comments the card stays.
  const fullPage = computed(
    () => !mobileMode.value && !(props.showEditor && !focusMode.value) && !hasAnnotations.value
  );

  // Overlay panel for annotations at narrow viewports
  const annotationOverlayOpen = ref(false);
  const annotationCount = computed(() => {
    const list = isRef(annotations) ? annotations.value : annotations;
    return list?.length ?? 0;
  });

  watch(showAnnotationCards, (visible) => {
    if (visible) annotationOverlayOpen.value = false;
  });

  watch(activeAnnotationId, (id) => {
    if (id !== null && (!showAnnotationCards.value || focusMode.value)) {
      annotationOverlayOpen.value = true;
    }
  });

  // Auto-open annotation overlay when marginalia search finds matches
  watch(searchMatchedAnnotationIds, (ids) => {
    if (ids.size > 0 && (!showAnnotationCards.value || focusMode.value)) {
      annotationOverlayOpen.value = true;
    }
  });

  // Clear marginalia highlights when search panel closes
  watch(
    () => props.showSearch,
    (open) => {
      if (!open) {
        searchMatchedAnnotationIds.value = new Set();
        searchCurrentMarginaliaId.value = null;
        searchQueryForMarginalia.value = "";
      }
    }
  );

  const { activate: activateOverlayClosable, deactivate: deactivateOverlayClosable } = useClosable({
    onClose: () => (annotationOverlayOpen.value = false),
    closeOnEsc: true,
    closeOnOutsideClick: false,
    autoActivate: false,
  });

  const overlayPanelRef = useTemplateRef("overlay-panel-ref");

  watch(annotationOverlayOpen, async (open) => {
    if (open) {
      activateOverlayClosable();
      await nextTick();
      overlayPanelRef.value?.focus();
    } else {
      deactivateOverlayClosable();
      overlayToggleRef.value?.focus();
    }
  });
</script>

<template>
  <Suspense>
    <div
      class="outer"
      :class="{ focus: focusMode, mobile: mobileMode, narrow: drawerOpen }"
      :data-testid="$attrs['data-testid']"
    >
      <div class="inner-wrapper">
        <div v-if="showEditor && !focusMode" data-testid="workspace-editor" class="inner left">
          <Editor v-model="file" />
        </div>

        <!-- RSM pins its phone bar and sheet to the nearest box with layout
             containment. This frame does not scroll, so they stay at the bottom
             of the preview while .inner.right scrolls under them. -->
        <div
          v-if="!mobileMode || !showEditor"
          class="preview-frame"
          :class="{ 'full-page': fullPage }"
        >
          <div ref="inner-right-ref" data-testid="manuscript-container" class="inner right">
            <div ref="middle-column-ref" class="middle-column">
              <Dock class="dock middle top">
                <ReaderTopbar
                  :revealed="!isMainTitleVisible"
                  :show-title="topbarFullyRevealed"
                  :current-section="currentSection"
                  :search-active="showSearch"
                >
                  <template v-if="showSearch" #search>
                    <TopbarSearch />
                  </template>
                </ReaderTopbar>
              </Dock>
              <Dock ref="main-dock-ref" class="dock middle main">
                <ManuscriptWrapper
                  v-if="file.html && contentLoaded && (!mobileMode || (mobileMode && !showEditor))"
                  ref="manuscript-ref"
                  data-testid="manuscript-viewer"
                  :class="{ 'title-visible': isMainTitleVisible }"
                  :html-string="file.html || ''"
                  :keys="true"
                  :show-footer="true"
                  :scroller="innerRef"
                />
                <ManuscriptPresence
                  v-if="file.html && contentLoaded && (!mobileMode || (mobileMode && !showEditor))"
                />
                <div
                  v-if="hasAnnotations && !mobileMode && showAnnotationCards"
                  ref="right-column-ref"
                  class="right-column"
                  :class="{ focus: focusMode }"
                >
                  <DockableAnnotations aligned />
                </div>
              </Dock>
            </div>
          </div>
        </div>

        <Transition name="overlay-slide">
          <div
            v-if="
              annotationsEnabled && annotationOverlayOpen && (!showAnnotationCards || focusMode)
            "
            ref="overlay-panel-ref"
            class="annotation-overlay"
            role="complementary"
            aria-label="Annotations panel"
            tabindex="-1"
          >
            <Pane :closable="true" @close="annotationOverlayOpen = false">
              <template #header>
                <span class="overlay-header-title">
                  <Icon name="MessageFilled" />
                  <h3>Marginalia</h3>
                </span>
              </template>
              <DockableAnnotations />
            </Pane>
          </div>
        </Transition>

        <button
          v-if="hasAnnotations && !mobileMode && !showAnnotationCards"
          ref="overlay-toggle-ref"
          class="annotation-overlay-toggle"
          :class="{ 'search-active': showSearch }"
          :aria-label="
            annotationOverlayOpen ? 'Hide annotations' : `Show ${annotationCount} annotations`
          "
          @click="annotationOverlayOpen = !annotationOverlayOpen"
        >
          <IconMessageFilled :size="16" />
          <span class="toggle-count">{{ annotationCount }}</span>
        </button>
        <Tooltip :anchor="overlayToggleRef" content="Annotations" placement="left" />
      </div>

      <!-- <Drawer :class="{ focus: focusMode, mobile: mobileMode }" /> -->
    </div>
  </Suspense>
</template>

<style scoped>
  .outer {
    --outer-padding: 8px;
    --topbar-height: 48px;

    display: flex;
    flex-direction: column;
    z-index: 1;
    box-shadow: var(--shadow-soft);
    background-color: var(--surface-page);
    border-radius: 16px;
    width: 100%;
    padding-top: 16px;
    will-change: width, left, border-radius;
    transition:
      width var(--transition-duration) ease,
      left var(--transition-duration) ease,
      border-radius var(--transition-duration) ease;
  }

  .outer.narrow {
    left: calc(var(--sidebar-width) + 64px);
    width: calc(100% - var(--sidebar-width) - 64px);
  }

  .outer.focus {
    width: 100%;
    left: 0;
    border-radius: 0;
  }

  .inner-wrapper {
    position: relative;
    height: 100%;
    display: flex;
    overflow-y: hidden;
    background-color: var(--surface-page);
    justify-content: center;
    will-change: border-radius, height, top;
    border-radius: 0 0 16px 16px;
    transition:
      border-radius var(--transition-duration) ease,
      height var(--transition-duration) ease,
      top var(--transition-duration) ease;
  }

  .inner {
    width: 50%;

    &.left {
      flex: 2;
      max-width: 600px;
      height: calc(100dvh - 32px);
      box-sizing: border-box;
      overflow: hidden;
      border-bottom-left-radius: 16px;
      border-bottom-right-radius: 16px;
      margin-inline: 16px 0;
      padding-bottom: 16px;
    }

    &.right {
      flex: 1;
      width: auto;
      min-width: 0;
      overflow-y: auto;
      overflow-x: hidden;
      border-bottom-left-radius: calc(16px - 12px);
      border-bottom-right-radius: calc(16px - 2px);
      /* RSM's minimap is 24px wide and sits over the right edge of the
         preview (.preview-frame has layout containment), so the paper keeps
         clear of it. */
      padding-inline: 16px calc(2px + 24px);
      padding-bottom: 16px;
      display: flex;
      align-items: flex-start;
      height: calc(100dvh - 32px);
      outline: none;
      scrollbar-width: none;
      &::-webkit-scrollbar {
        display: none;
      }

      /* Pending cue for a cold source jump (std-fda7): a busy pointer while the
         jump resolves. :deep reaches the v-html rendered manuscript content, whose
         links and text would otherwise set their own cursor. */
      &.nav-pending {
        cursor: progress;
        :deep(*) {
          cursor: progress;
        }
      }
    }
  }

  .outer.mobile {
    padding-top: 0;
    height: calc(100% - var(--mobile-bar-height));
    border-radius: 0;
  }

  .outer.mobile .inner.left {
    width: 100%;
    padding: 8px;
    margin-inline: 0;
  }

  .inner.focus {
    top: 0;
    height: 100%;
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
  }

  .preview-frame {
    flex: 3;
    width: 50%;
    min-width: 0;
    display: flex;
    contain: layout;

    /* The card's width and left edge, as Canvas lays it out in .inner.right:
       16px and 2px of padding, RSM's 24px minimap, and the card centred in
       what is left, at most the Reading width. */
    --card-w: min(var(--content-max-width), 100% - 42px);
    --card-left: calc(16px + (100% - 42px - var(--card-w)) / 2);
    --card-radius: var(--radius-lg);
  }
  /* No card: RSM lays the paper out against the whole preview, as on an RSM
     page, so its strip and panel sit at the left of the preview. */
  .preview-frame.full-page .inner.right {
    container: rsm-page / inline-size;
  }
  .preview-frame.full-page :deep(.rsm-mount) {
    container: none;
  }
  .preview-frame.full-page .inner.right .dock.main.middle,
  .preview-frame.full-page .inner.right .middle-column .dock.top.middle {
    max-width: none;
  }
  .preview-frame.full-page :deep(.rsm-manuscript) {
    border: none;
    border-radius: 0;
    box-shadow: none;
  }

  /* With the editor open and comments shown, the card sits at the left. */
  .inner.left + .preview-frame:has(.right-column) {
    --card-left: 16px;
  }

  /* On a desktop, in RSM's phone layout, its bar is the bottom edge of the rounded card, 16px
     above the frame's bottom like the card, and a page coloured shadow below
     it hides the rest of the card, which scrolls on behind the bar. A view
     opens as a sheet above the bar, inside the card. */
  @container rsm-page (width < 768px) {
    .outer:not(.mobile) .preview-frame:not(.full-page) :deep(.manuscriptwrapper .rail-strip) {
      left: var(--card-left);
      right: auto;
      bottom: 16px;
      width: var(--card-w);
      box-sizing: border-box;
      border: var(--border-extrathin) solid var(--border-primary);
      border-radius: 0 0 var(--card-radius) var(--card-radius);
      box-shadow:
        var(--shadow-soft),
        0 28px 0 28px var(--surface-page);
    }
    .outer:not(.mobile)
      .preview-frame:not(.full-page)
      :deep(.manuscriptwrapper .proof-rail.active.open) {
      left: calc(var(--card-left) + var(--chunk-sixth));
      right: auto;
      bottom: calc(16px + 48px + 3 * var(--chunk-sixth) + var(--border-extrathin));
      width: calc(var(--card-w) - 2 * var(--chunk-sixth));
      box-sizing: border-box;
    }
  }

  /* On Studio's phone layout, RSM's views are in Studio's "more" list, so the
     screen has one bar. A view opens as a sheet above Studio's bar, with the
     same insets as Studio's own sheets. */
  .outer.mobile .preview-frame :deep(.manuscriptwrapper .rail-strip) {
    display: none;
  }
  /* RSM opens its highlight row inside its own bar. While the row is open, that
     bar is drawn where Studio's bar is (the preview ends at the top of Studio's
     bar, and the preview is the box that the fixed bar is placed in), so the
     row takes the place of Studio's buttons, as it takes the place of RSM's
     buttons on an RSM page. Sidebar.vue hides Studio's bar meanwhile, and the
     wrapper stops clipping so that the bar can be drawn below the preview. */
  .outer.mobile .inner-wrapper:has(.rail-strip > .rsm-hl-row:not([hidden])) {
    overflow: visible;
  }
  .outer.mobile
    .preview-frame
    :deep(.manuscriptwrapper .rail-strip:has(> .rsm-hl-row:not([hidden]))) {
    display: flex;
    top: 100%;
    bottom: auto;
    left: 0;
    right: 0;
    height: var(--mobile-bar-height);
    padding: 0 0 env(safe-area-inset-bottom, 0px);
    box-sizing: border-box;
    border: 0;
    border-top: var(--border-extrathin) solid var(--border-primary);
    border-radius: 16px 16px 0 0;
    background-color: var(--surface-hover);
  }
  .outer.mobile .preview-frame :deep(.manuscriptwrapper .rail-strip > .rsm-hl-row) {
    background: transparent;
  }
  @container rsm-page (width < 768px) {
    .outer.mobile .preview-frame :deep(.manuscriptwrapper .proof-rail.active.open) {
      left: 8px;
      right: 8px;
      bottom: 8px;
    }
  }

  .inner.right .middle-column {
    flex: 1;
    min-width: 0;
  }

  .inner.right .right-column {
    position: absolute;
    left: 100%;
    top: 0;
    width: 280px;
    max-width: v-bind(rightColumnMaxWidth);
    overflow: hidden;
    transition: opacity var(--transition-duration) ease;
  }

  .inner.right .right-column.focus {
    opacity: 0;
    pointer-events: none;
  }

  .outer.mobile .inner.right .middle-column {
    width: 100%;
  }

  .inner.right .middle-column .dock.top.middle {
    position: sticky;
    top: 0;
    z-index: 2;
    max-width: var(--content-max-width);
    margin: 0 auto;

    /* Cover the manuscript's box-shadow, which reaches past the column */
    &::before {
      content: "";
      position: absolute;
      top: 0;
      left: -40px;
      right: -40px;
      height: 100%;
      background: var(--surface-page);
      z-index: -1;
    }

    height: v-bind(dockHeight);
    clip-path: v-bind(topbarClipPath);

    &::after {
      content: "";
      position: absolute;
      bottom: -1.125em;
      left: var(--border-extrathin);
      right: var(--border-extrathin);
      height: 1.125em;
      background: linear-gradient(to bottom, var(--surface-page), transparent);
      pointer-events: none;
      opacity: v-bind(topbarGradientOpacity);
    }
  }

  /* RSM's Reading width (the Width tile in the settings drawer), as on an RSM page. */
  .inner.right .dock.main {
    max-width: var(--content-max-width);
    position: relative;
    top: v-bind(mainDockTop);
    overflow-x: visible;
    will-change: padding-top;
    margin: 0 auto;
    height: fit-content;
    transition: padding-top var(--transition-duration) ease;

    &.middle {
      min-height: 100%;
      max-width: var(--content-max-width);
    }
  }

  /* When editor is open AND annotations visible, push manuscript left for card room */
  .inner.left + .preview-frame .dock.main:has(.right-column) {
    margin: 0;
  }

  .inner.left + .preview-frame .middle-column:has(.right-column) .dock.top.middle {
    margin: 0;
  }

  /* When editor is open with no annotations, give editor more room */
  .inner.left:has(+ .preview-frame:not(:has(.right-column))) {
    max-width: 640px;
  }

  .outer.mobile .inner.right {
    padding: 0;
  }

  .outer.mobile .inner.right .dock.main.middle {
    padding-top: 16px;
  }

  .outer.mobile .inner.right .dock.main.middle :deep(.rsm-manuscript) {
    box-shadow: none;
    border-color: transparent;
    padding-inline: 0;
    padding-block: 16px;
  }

  :deep(.rsm-manuscript) {
    padding-block: 32px;
    border-radius: var(--radius-lg);
    border: var(--border-extrathin) solid var(--border-primary);
    box-shadow: var(--shadow-soft);
  }

  .drawer.focus {
    opacity: 0;
    transition: opacity var(--transition-duration) ease;
  }

  :deep(.manuscriptwrapper .hr:focus) {
    outline: none;
  }

  .annotation-overlay-toggle {
    position: absolute;
    top: 8px;
    right: 38px;
    z-index: 3;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 10px 0 8px;
    border-radius: 8px;
    border: var(--border-extrathin) solid var(--border-primary);
    background: var(--surface-page);
    color: var(--gray-700);
    cursor: pointer;
    transition:
      var(--transition-bg-color),
      var(--transition-bd-color),
      box-shadow 0.15s ease;
  }

  .annotation-overlay-toggle.search-active {
    top: 56px;
  }

  .annotation-overlay-toggle:hover {
    background: var(--surface-hover);
    box-shadow: var(--shadow-soft);
    color: var(--gray-800);
  }

  .annotation-overlay-toggle:focus-visible {
    outline: 2px solid var(--border-action);
    outline-offset: 2px;
  }

  .toggle-count {
    font-size: 12px;
    font-weight: var(--weight-medium);
    color: var(--gray-800);
    line-height: 1;
  }

  .annotation-overlay {
    position: fixed;
    top: 8px;
    right: calc(var(--chunk) / 2 + 0.125rem);
    bottom: 8px;
    width: 280px;
    z-index: 999;
    display: flex;
    flex-direction: column;
    box-shadow: var(--shadow-strong), var(--shadow-soft);
    border-radius: 16px;
    overflow: hidden;
    outline: none;
  }

  .overlay-header-title {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .annotation-overlay :deep(.pane) {
    height: 100%;
    box-shadow: none;
    background-color: var(--surface-page);
  }

  .annotation-overlay :deep(.annotations) {
    padding: 8px 4px;
  }

  .overlay-slide-enter-active {
    transition: transform 0.3s ease-out;
  }
  .overlay-slide-leave-active {
    transition: transform 0.3s ease-in;
  }
  .overlay-slide-enter-from,
  .overlay-slide-leave-to {
    transform: translateX(100%);
  }
</style>
