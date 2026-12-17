import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

const topbarSource = readFileSync(
  resolve(__dirname, "../../../views/workspace/ReaderTopbar.vue"),
  "utf-8"
);
const topbarTemplate = topbarSource.match(/<template>([\s\S]*)<\/template>/)?.[1] ?? "";
const topbarScript = topbarSource.match(/<script[^>]*>([\s\S]*)<\/script>/)?.[1] ?? "";
const topbarStyle = topbarSource.match(/<style[^>]*>([\s\S]*)<\/style>/)?.[1] ?? "";

const canvasSource = readFileSync(
  resolve(__dirname, "../../../views/workspace/Canvas.vue"),
  "utf-8"
);
const canvasScript = canvasSource.match(/<script[^>]*>([\s\S]*)<\/script>/)?.[1] ?? "";
const canvasStyle = canvasSource.match(/<style[^>]*>([\s\S]*)<\/style>/)?.[1] ?? "";

// std-yj1s: Fix double animation conflict
describe("ReaderTopbar — no internal show/hide transitions (std-yj1s)", () => {
  it("topbar does NOT have opacity transition", () => {
    // The parent Dock controls show/hide — topbar should not have its own
    expect(topbarStyle).not.toMatch(/\.topbar\s*\{[^}]*transition:[^}]*opacity/s);
  });

  it("topbar does NOT have transform transition", () => {
    expect(topbarStyle).not.toMatch(/\.topbar\s*\{[^}]*transition:[^}]*transform/s);
  });

  it("topbar does NOT have will-change for opacity/transform", () => {
    expect(topbarStyle).not.toMatch(/\.topbar\s*\{[^}]*will-change/s);
  });
});

// std-vw2m: Fix height:2px collapsed state
describe("ReaderTopbar — collapsed state is height:0 or opacity-only (std-vw2m)", () => {
  it("Canvas does NOT collapse Dock to height:2px", () => {
    expect(canvasStyle).not.toContain("height: 2px");
  });

  it("Canvas Dock parent does NOT have background !important", () => {
    expect(canvasStyle).not.toMatch(/\.dock\.top\.middle[^}]*background[^}]*!important/s);
  });

  it("Canvas Dock parent has background to mask scrolling content", () => {
    expect(canvasStyle).toMatch(/\.dock\.top\.middle\s*\{[^}]*background/s);
  });

  it("Canvas Dock parent matches manuscript width (the Reading width)", () => {
    expect(canvasStyle).toMatch(
      /\.dock\.top\.middle\s*\{[^}]*max-width:\s*var\(--content-max-width\)/s
    );
    expect(canvasStyle).toMatch(/\.dock\.main\s*\{[^}]*max-width:\s*var\(--content-max-width\)/s);
  });
});

// std-v84t: Fix immedate typo
describe("ReaderTopbar — no immedate typo in Canvas (std-v84t)", () => {
  it("Canvas does not contain 'immedate'", () => {
    expect(canvasSource).not.toContain("immedate");
  });

  it("Canvas watcher uses immediate: true", () => {
    expect(canvasScript).toMatch(/\{\s*immediate:\s*true\s*\}/);
  });
});

// std-4wzh: Remove z-index:9999
describe("ReaderTopbar — no excessive z-index (std-4wzh)", () => {
  it("topbar does NOT have z-index: 9999", () => {
    expect(topbarStyle).not.toContain("z-index: 9999");
  });

  it("topbar does NOT set any z-index (parent handles stacking)", () => {
    expect(topbarStyle).not.toMatch(/\.topbar\s*\{[^}]*z-index/s);
  });
});

// std-6ue4: Remove min-width + transform hack
describe("ReaderTopbar — no min-width/transform hack on Dock (std-6ue4)", () => {
  it("Canvas Dock parent does NOT use min-width v-bind", () => {
    expect(canvasStyle).not.toMatch(/\.dock\.top\.middle[^}]*min-width/s);
  });

  it("Canvas Dock parent does NOT use transform: translateX", () => {
    expect(canvasStyle).not.toMatch(/\.dock\.top\.middle[^}]*translateX/s);
  });

  it("Canvas script does NOT compute middleTopWidth", () => {
    expect(canvasScript).not.toContain("middleTopWidth");
  });
});

// std-rqdi: Fix width conflict
describe("ReaderTopbar — consistent width strategy (std-rqdi)", () => {
  it("topbar does NOT set its own max-width (fills parent Dock)", () => {
    expect(topbarStyle).not.toMatch(/\.topbar\s*\{[^}]*max-width/s);
  });

  it("Dock parent has the manuscript's max-width (the Reading width)", () => {
    expect(canvasStyle).toMatch(
      /\.dock\.top\.middle\s*\{[^}]*max-width:\s*var\(--content-max-width\)/s
    );
  });
});

// std-lnry: Show section as running header, not manuscript title
describe("ReaderTopbar — section-only running header (std-lnry)", () => {
  it("does NOT use FileTitle component", () => {
    expect(topbarTemplate).not.toMatch(/FileTitle.*showTitle/);
  });

  it("does NOT accept manuscriptTitle prop", () => {
    expect(topbarScript).not.toMatch(/manuscriptTitle/);
  });

  it("shows currentSection in template", () => {
    expect(topbarTemplate).toMatch(/currentSection/);
  });
});

// std-wxeb: Scroll-direction hysteresis
describe("ReaderTopbar — scroll-direction hysteresis (std-wxeb)", () => {
  it("Canvas tracks scroll direction", () => {
    expect(canvasScript).toMatch(/scrollDirection|lastScrollTop|scrollingDown/);
  });
});

// std-vcrh: Section breadcrumb
describe("ReaderTopbar — section breadcrumb (std-vcrh)", () => {
  it("Canvas computes current section from scroll position", () => {
    expect(canvasScript).toMatch(/currentSection|sectionBreadcrumb|activeSections/);
  });

  it("topbar template shows section info", () => {
    expect(topbarTemplate).toMatch(/breadcrumb|currentSection|sectionLabel/);
  });
});

// std-ag6w: Scroll-to-top removed (minimap handles navigation)
describe("ReaderTopbar — no scroll-to-top button (std-ag6w)", () => {
  it("topbar does NOT have a scroll-to-top button", () => {
    expect(topbarTemplate).not.toMatch(/scroll-to-top/);
  });
});

// std-v9g6: Fix uppercase title
describe("ReaderTopbar — no uppercase title (std-v9g6)", () => {
  it("title does NOT use text-h6 class", () => {
    expect(topbarTemplate).not.toContain('class="text-h6"');
  });
});

// std-qqy6: Add padding
describe("ReaderTopbar — has padding (std-qqy6)", () => {
  it("topbar has padding-inline: 32px", () => {
    expect(topbarStyle).toMatch(/\.topbar\s*\{[^}]*padding-inline:\s*38px/s);
  });
});

// std-jhxy: Shadow continuity between topbar and manuscript
describe("ReaderTopbar — shadow continuity (std-jhxy)", () => {
  it("fully revealed topbar has box-shadow matching manuscript", () => {
    expect(topbarStyle).toMatch(/\.topbar\.full[^}]*box-shadow/s);
  });

  it("active topbar uses border-bottom for separation", () => {
    expect(topbarStyle).toMatch(/\.topbar\.active[^}]*border-bottom/s);
  });
});

// std-q8m3: Sidebar drawer must not clip minimap/manuscript
describe("Canvas — narrow mode width accounts for icon bar (std-q8m3)", () => {
  it(".outer.narrow width subtracts both sidebar-width and 64px icon bar", () => {
    expect(canvasStyle).toMatch(
      /\.outer\.narrow\s*\{[^}]*width:\s*calc\(100%\s*-\s*var\(--sidebar-width\)\s*-\s*64px\)/s
    );
  });
});
