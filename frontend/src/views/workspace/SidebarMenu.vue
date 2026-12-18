<script setup>
  import {
    ref,
    toRef,
    watch,
    watchEffect,
    inject,
    useTemplateRef,
    onMounted,
    onBeforeUnmount,
  } from "vue";
  import { useRouter } from "vue-router";
  import { useKeyboardShortcuts } from "@/composables/useKeyboardShortcuts.js";
  import SidebarItem from "./SidebarItem.vue";

  const props = defineProps({
    items: { type: Array, required: true },
  });
  const emit = defineEmits(["on", "off"]);
  const items = toRef(() => props.items);

  const drawerOpen = inject("drawerOpen");

  // Watch for drawer state changes and implement exclusive behavior
  watch(
    () => items.value.filter((item) => item.type === "drawer").map((item) => item.state),
    (newStates, oldStates) => {
      const drawerItems = items.value.filter((item) => item.type === "drawer");

      // First, determine if any drawer should be open
      const anyDrawerOpen = newStates.some((state) => state);
      drawerOpen.value = anyDrawerOpen;

      // Then handle individual drawer state changes
      newStates.forEach((isOpen, drawerIndex) => {
        const wasOpen = oldStates?.[drawerIndex] || false;
        const itemIndex = items.value.indexOf(drawerItems[drawerIndex]);

        if (isOpen && !wasOpen) {
          // A drawer was opened - close all other drawers
          drawerItems.forEach((item, otherDrawerIndex) => {
            if (otherDrawerIndex !== drawerIndex && item.state) {
              item.state = false;
              const otherItemIndex = items.value.indexOf(item);
              emit("off", otherItemIndex);
            }
          });
          emit("on", itemIndex);
        } else if (!isOpen && wasOpen) {
          // A drawer was closed
          emit("off", itemIndex);
        }
      });
    },
    { deep: true }
  );

  // Keys
  const userMenuRef = useTemplateRef("user-menu");
  const toggleUserMenu = () => {
    userMenuRef.value?.toggle();
  };
  watchEffect(() => {
    if (!items.value) return;
    useKeyboardShortcuts(
      Object.fromEntries([
        ...items.value
          .filter((obj) => obj.key && obj.type === "drawer")
          .map((obj) => {
            const index = items.value.indexOf(obj);
            return [`p,${obj.key}`, { fn: () => (obj.state = !obj.state) }];
          }),
        ["u", { fn: () => toggleUserMenu(), description: "Toggle user menu" }],
      ])
    );
  });

  const focusMode = inject("focusMode");
  const mobileMode = inject("mobileMode");

  // On a phone RSM's own bar is hidden, and its views are listed first in the
  // "more" list instead. They are read from the bar in the rendered paper when
  // the list opens, because the views on offer depend on the document. Reading
  // is left out: settings shows the same choices. A tap presses RSM's button.
  const rsmViews = ref([]);
  const readRsmViews = () => {
    const btns = document.querySelectorAll(
      '.preview-frame .rail-strip-btn:is([data-mode="grouped"][data-view], [data-mode="both"])'
    );
    rsmViews.value = [...btns]
      .filter((b) => b.dataset.view !== "reading" && b.getAttribute("aria-disabled") !== "true")
      .map((b) => ({
        button: b,
        label: b.querySelector(".rail-strip-label")?.textContent || b.getAttribute("aria-label"),
        icon: b.querySelector("svg")?.outerHTML || "",
      }));
  };

  // RSM's sheet is open while html has the rail-open class (sidebar.js).
  const rsmSheetOpen = ref(false);
  let classWatch = null;
  onMounted(() => {
    const html = document.documentElement;
    const read = () => (rsmSheetOpen.value = html.classList.contains("rail-open"));
    read();
    classWatch = new MutationObserver(read);
    classWatch.observe(html, { attributes: true, attributeFilter: ["class"] });
  });
  onBeforeUnmount(() => classWatch?.disconnect());

  // On a phone the drawers and RSM's views open from the "more" list. While one
  // is open, "more" shows as pressed and a tap on it closes it. RSM's sheet
  // closes from its own pressed button, as on RSM's bar.
  const onMore = (toggle) => {
    readRsmViews();
    if (rsmSheetOpen.value) {
      document.querySelector('.preview-frame .rail-strip-btn[data-view][aria-pressed="true"]')?.click();
    } else if (drawerOpen.value) {
      items.value.forEach((item) => {
        if (item.type === "drawer") item.state = false;
      });
    } else {
      toggle();
    }
  };
  const xsMode = inject("xsMode");
  const router = useRouter();
</script>

<template>
  <div class="sb-menu" :class="[mobileMode ? 'mobile' : '', xsMode ? 'xs' : '']">
    <template v-if="!mobileMode">
      <template v-for="(it, idx) in items" :key="it.name + idx">
        <Separator v-if="it.name === 'Separator'" />
        <SidebarItem
          v-else-if="it.type === 'toggle'"
          v-model="it.state"
          :icon="it.icon"
          :label="it.label"
          @on="emit('on', idx)"
          @off="emit('off', idx)"
        />
        <SidebarItem
          v-else-if="it.type === 'drawer'"
          v-model="it.state"
          :icon="it.icon"
          :label="it.label"
          type="outline"
        />
      </template>
      <SidebarItem v-model="focusMode" icon="LayoutOff" label="focus" />
      <UserMenu ref="user-menu" />
    </template>

    <template v-if="mobileMode">
      <SidebarItem icon="Home" label="Home" @click="router.push('/')" />
      <template v-for="(it, idx) in items" :key="it.name + idx">
        <SidebarItem
          v-if="it.type === 'toggle'"
          v-model="it.state"
          :icon="it.icon"
          :label="it.label"
          @on="emit('on', idx)"
          @off="emit('off', idx)"
        />
      </template>
      <ContextMenu variant="slot" sheet>
        <template #trigger="{ toggle, isOpen }">
          <SidebarItem
            :model-value="isOpen || drawerOpen || rsmSheetOpen"
            icon="Menu3"
            label="more"
            data-testid="mobile-menu-button"
            @update:model-value="onMore(toggle)"
          />
        </template>
        <ContextMenuItem
          v-for="view in rsmViews"
          :key="view.label"
          :icon-html="view.icon"
          :caption="view.label"
          @click="view.button.click()"
        />
        <div v-if="rsmViews.length" class="more-sep" role="separator" />
        <template v-for="(it, idx) in items" :key="it.name + idx">
          <ContextMenuItem
            v-if="it.type === 'drawer'"
            :icon="it.icon"
            :caption="it.label"
            @click="it.state = true"
          />
        </template>
      </ContextMenu>
    </template>
  </div>
</template>

<style scoped>
  .sb-menu {
    position: fixed;
    padding-bottom: 32px;
    left: 0;
    opacity: 1;
    will-change: opacity;
    height: calc(100% - 80px);
    display: flex;
  }

  .sb-menu > .sb-item:last-child {
    padding-inline: 4px;
    padding-block: 8px;
  }

  .sb-menu:not(.mobile) {
    width: 64px;
    padding-inline: 8px;
    flex-direction: column;

    /* no scrollbar in any browser */
    overflow-y: auto;
    scrollbar-width: none;
    -ms-overflow-style: none;
    &::-webkit-scrollbar {
      display: none;
    }

    & > * {
      margin-bottom: 12px;
    }
    & > *:last-child {
      margin-bottom: 0px;
    }
  }

  .more-sep {
    border-top: var(--border-extrathin) solid var(--border-primary);
    margin: 6px 12px;
  }

  .sb-menu.mobile {
    display: flex;
    width: 100%;
    padding-inline: 16px;
    padding-block: 3px 0;
    justify-content: space-between;
    position: fixed;
    left: 0;
    opacity: 1;
    height: 100%;
    flex-direction: row;

    & .sb-item {
      padding-inline: 0;
      align-items: center;
    }

    & .sb-item > :deep(.sb-item-label) {
      width: 32px;
      margin: 0;
      display: flex;
      justify-content: center;
    }
  }
</style>
