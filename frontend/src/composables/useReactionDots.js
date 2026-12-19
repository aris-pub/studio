import { watch } from "vue";

// RSM's minimap draws a dot for every element with data-minimap-mark. A block
// with a reaction gets one, named after the reaction, and main.css gives each
// reaction its color.
export function useReactionDots(reactions, rootRef) {
  function applyReactionDots() {
    const root = rootRef.value;
    if (!root) return;
    root.querySelectorAll('[data-minimap-mark^="reaction-"]').forEach((el) => {
      el.removeAttribute("data-minimap-mark");
    });
    for (const rxn of reactions.value || []) {
      if (!rxn.node_id || !rxn.reaction_type) continue;
      const block = root.querySelector(`[data-nodeid="${rxn.node_id}"]`);
      if (block && !block.hasAttribute("data-minimap-mark")) {
        block.setAttribute("data-minimap-mark", `reaction-${rxn.reaction_type}`);
      }
    }
  }

  watch(reactions, applyReactionDots, { deep: true });
  return { applyReactionDots };
}
