import { useEventListener } from "@vueuse/core";

const withoutHash = (url) => (url ?? "").split("#")[0];

/**
 * On Back and Forward, sets the scroll position of an element to the position
 * that it had at that history entry.
 *
 * RSM jumps inside a paper by URL hash. A browser restores the scroll position
 * of the window on Back and Forward, but not the position of an element that
 * scrolls. Without this, Back after a jump changes the URL and leaves the
 * element at the target of the jump.
 *
 * Positions are kept in memory under the key that the Navigation API gives each
 * history entry. That key stays the same when Vue Router, Canvas.vue or RSM
 * replace history.state. In a browser without the Navigation API this does
 * nothing.
 *
 * @param {import("vue").Ref<HTMLElement|null>} elRef - The element that scrolls
 */
export function useScrollHistory(elRef) {
  const navigation = window.navigation;
  if (!navigation) return;

  const positions = new Map();
  let pending;

  // This event fires before the browser scrolls to a hash target, so the
  // element is still at its position for the entry that the reader leaves.
  useEventListener(navigation, "currententrychange", (event) => {
    pending = undefined;
    if (!elRef.value) return;
    positions.set(event.from.key, elRef.value.scrollTop);
    const entry = navigation.currentEntry;
    const onlyHashChanged = withoutHash(event.from.url) === withoutHash(entry.url);
    if (event.navigationType === "traverse" && onlyHashChanged) pending = positions.get(entry.key);
  });

  // WebKit scrolls the element to the hash target between currententrychange
  // and popstate, so the position is set at popstate.
  useEventListener(window, "popstate", () => {
    if (pending !== undefined && elRef.value) elRef.value.scrollTop = pending;
    pending = undefined;
  });
}
