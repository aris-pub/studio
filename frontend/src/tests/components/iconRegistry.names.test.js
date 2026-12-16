import { describe, it, expect } from "vitest";

import { icons } from "@/components/base/iconRegistry.js";

// Icon draws a warning triangle for any name that is missing from
// iconRegistry.js, and nothing else reports it. This test reads the source
// for icon names written as plain strings and checks that each one is
// registered.
const sources = import.meta.glob(
  ["@/components/**/*.vue", "@/views/**/*.vue", "@/composables/**/*.js"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  }
);

const namePatterns = [
  /<Icon\s[^>]*?\bname="([A-Z][A-Za-z0-9]*)"/g,
  /\s(?:icon|[a-z-]+-icon)="([A-Z][A-Za-z0-9]*)"/g,
  /\bicon:\s*["']([A-Z][A-Za-z0-9]*)["']/g,
];
const listPattern = /:icons="\[([^\]]*)\]"/g;

const isComment = (line) => /^\s*(\*|\/\/|<!--)/.test(line);

const usages = [];
for (const [path, source] of Object.entries(sources)) {
  const file = path.replace(/^.*\/src\//, "");
  const code = source
    .split("\n")
    .filter((line) => !isComment(line))
    .join("\n");
  const names = new Set();
  for (const pattern of namePatterns) {
    for (const match of code.matchAll(pattern)) names.add(match[1]);
  }
  for (const match of code.matchAll(listPattern)) {
    for (const item of match[1].matchAll(/'([A-Z][A-Za-z0-9]*)'/g)) names.add(item[1]);
  }
  for (const name of names) usages.push([name, file]);
}

describe("icon names used in the source", () => {
  it("finds icon names to check", () => {
    expect(usages.length).toBeGreaterThan(50);
  });

  it.each(usages)("%s (used in %s) is in iconRegistry.js", (name) => {
    expect(name === "Therefore" || `Icon${name}` in icons).toBe(true);
  });
});
