import { describe, it, expect } from "vitest";
import { ref, nextTick } from "vue";
import { useReactionDots } from "@/composables/useReactionDots.js";

function paper() {
  const root = document.createElement("div");
  root.innerHTML = '<div data-nodeid="1">one</div><div data-nodeid="2">two</div>';
  return root;
}

describe("useReactionDots", () => {
  it("marks each block with a reaction for RSM's minimap", () => {
    const root = paper();
    const reactions = ref([{ node_id: 2, reaction_type: "heart" }]);
    const { applyReactionDots } = useReactionDots(reactions, ref(root));
    applyReactionDots();
    expect(root.querySelector('[data-nodeid="2"]').getAttribute("data-minimap-mark")).toBe(
      "reaction-heart"
    );
    expect(root.querySelector('[data-nodeid="1"]').hasAttribute("data-minimap-mark")).toBe(false);
  });

  it("moves the dots when the reactions change", async () => {
    const root = paper();
    const reactions = ref([{ node_id: 2, reaction_type: "heart" }]);
    const { applyReactionDots } = useReactionDots(reactions, ref(root));
    applyReactionDots();
    reactions.value = [{ node_id: 1, reaction_type: "star" }];
    await nextTick();
    expect(root.querySelector('[data-nodeid="1"]').getAttribute("data-minimap-mark")).toBe(
      "reaction-star"
    );
    expect(root.querySelector('[data-nodeid="2"]').hasAttribute("data-minimap-mark")).toBe(false);
  });

  it("does nothing without a paper", () => {
    const { applyReactionDots } = useReactionDots(
      ref([{ node_id: 1, reaction_type: "star" }]),
      ref(null)
    );
    expect(() => applyReactionDots()).not.toThrow();
  });
});
