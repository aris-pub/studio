import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

// These tests verify CSS structure in Canvas.vue to prevent regressions
// in the scroll container layout.

const canvasSource = readFileSync(
  resolve(__dirname, "../../../views/workspace/Canvas.vue"),
  "utf-8"
);

describe("Canvas.vue — scroll container layout (std-gf5h)", () => {
  it("overflow-y: auto is on .inner.right, NOT on .middle-column", () => {
    // .inner.right should have overflow-y: auto
    expect(canvasSource).toMatch(/&\.right\s*\{[^}]*overflow-y:\s*auto/s);

    // .middle-column should NOT have overflow-y
    const middleColumnMatch = canvasSource.match(/\.inner\.right\s+\.middle-column\s*\{([^}]*)\}/s);
    if (middleColumnMatch) {
      expect(middleColumnMatch[1]).not.toContain("overflow-y");
    }
  });

  it(".inner.right hides native scrollbar (minimap replaces it)", () => {
    expect(canvasSource).toContain("scrollbar-width: none");
    expect(canvasSource).toMatch(/::-webkit-scrollbar/);
  });

  it(".inner.right has align-items: flex-start", () => {
    expect(canvasSource).toMatch(/&\.right\s*\{[^}]*align-items:\s*flex-start/s);
  });
});

describe("Canvas.vue — manuscript centering", () => {
  it("manuscript is centered by default (margin: 0 auto on .dock.main)", () => {
    const dockMainMatch = canvasSource.match(/\.inner\.right\s+\.dock\.main\s*\{([^}]*)\}/s);
    expect(dockMainMatch).toBeTruthy();
    expect(dockMainMatch[1]).toContain("margin: 0 auto");
  });

  it("the editor column is at most 640px wide", () => {
    expect(canvasSource).toMatch(/\.inner\.left\s*\{[^}]*max-width:\s*640px/s);
  });

  it(".middle-column is always flex: 1 (not conditional on annotations)", () => {
    const middleColMatch = canvasSource.match(/\.inner\.right\s+\.middle-column\s*\{([^}]*)\}/s);
    expect(middleColMatch).toBeTruthy();
    expect(middleColMatch[1]).toContain("flex: 1");
    // Should NOT have a .no-annotations conditional
    expect(canvasSource).not.toContain("no-annotations");
  });
});

describe("DockableAnnotations container — padding and gap (std-gf5h cont.)", () => {
  const dockableSource = readFileSync(
    resolve(__dirname, "../../../views/workspace/DockableAnnotations.vue"),
    "utf-8"
  );

  it("has padding 16px 12px", () => {
    expect(dockableSource).toContain("padding: 16px 12px");
  });

  it("has flex column layout with 12px gap", () => {
    expect(dockableSource).toContain("flex-direction: column");
    expect(dockableSource).toContain("gap: 12px");
  });
});
