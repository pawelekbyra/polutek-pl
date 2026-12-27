import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "app/components/watch-actions.module.css"), "utf8").replace(/\r\n/g, "\n");

it("under 360px Premium, likes and Share keep one row: Share is an icon, nothing older splits the row again", () => {
  const start = css.indexOf("@media (max-width: 359px) {");
  expect(start).toBeGreaterThan(css.lastIndexOf("@media (max-width: 420px)"));
  const narrow = css.slice(start, css.indexOf("\n}\n", start));
  expect(narrow).toMatch(/\.actionRail > :last-child \{\s*flex: 0 0 36px;/);
  expect(narrow).toMatch(/\.secondaryAction > span \{\s*display: none;/);
  expect(css).not.toContain("@media (max-width: 340px)");
  expect(narrow).toMatch(/\.subscribeAction > svg \{\s*display: none;/);
});

it("the Share button keeps its name when only the icon shows", () => {
  expect(readFileSync(join(process.cwd(), "app/components/ShareButton.tsx"), "utf8")).toContain("aria-label={copy.triggerLabel}");
});

it("the like cluster is full-width only where the row is a grid (phones), so tablets keep the buttons in one row", () => {
  expect(css).toMatch(/@media \(max-width: 639px\) \{\s*\.actionRail \.actionCluster \{\s*width: 100%;/);
  expect(css).not.toMatch(/@media \(max-width: 1023px\) \{\s*\.actionRail \.actionCluster/);
});
