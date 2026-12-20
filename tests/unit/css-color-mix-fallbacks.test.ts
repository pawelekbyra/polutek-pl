import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { declarationsOf, resolveColorMixes, sameColors, type Declaration } from "./helpers/css-color-mix";

/**
 * Safari/iOS before 16.2 has no color-mix(). In every stylesheet of app/ (globals.css and CSS modules) a declaration that
 * uses it must have a static twin that old browsers keep:
 *  - ordinary property: the same property with rgba()/hex earlier in the same rule (a browser that does not know color-mix()
 *    drops the later declaration at parse time);
 *  - custom property (--x): a static definition in the same selector earlier, the color-mix() one inside
 *    `@supports (color: color-mix(...))` (a custom property accepts anything, so it would win and then be invalid at use).
 * The static value must be what the mix computes (sRGB, within rounding).
 */
function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name === ".next") return [];
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith(".css") ? [p.replace(/\\/g, "/")] : [];
  });
}

const files = ["app/globals.css", ...cssFiles("app").filter((f) => f !== "app/globals.css")];
const byFile = new Map(files.map((f) => [f, declarationsOf(f, readFileSync(f, "utf8"))]));

// First definition wins (globals.css first), so colours resolve to the :root values, not a scoped override.
const vars = new Map<string, string>();
for (const decls of byFile.values()) for (const d of decls) if (d.prop.startsWith("--") && !vars.has(d.prop)) vars.set(d.prop, d.value);
const lookup = (name: string) => vars.get(name);

const isMixSupports = (p: string) => /^@supports\s*\(color:\s*color-mix\(/.test(p);
const keyOf = (d: Declaration) => d.path.filter((p) => !isMixSupports(p)).join(" > ");

describe("color-mix() has a static twin for Safari < 16.2", () => {
  const mixed = [...byFile.values()].flat().filter((d) => d.value.includes("color-mix("));

  it("finds the mixes", () => {
    expect(mixed.length).toBeGreaterThan(100);
  });

  it.each(mixed.map((d) => [`${d.file} ${keyOf(d)} { ${d.prop} }`, d] as const))("%s", (_name, d) => {
    const decls = byFile.get(d.file)!;
    const want = resolveColorMixes(d.value, lookup);
    if (d.prop.startsWith("--")) {
      expect(d.path.some(isMixSupports), "a custom property with color-mix() must sit inside @supports (color: color-mix(...))").toBe(true);
      const twin = decls.find((o) => o.prop === d.prop && o.index < d.index && keyOf(o) === keyOf(d) && !o.path.some(isMixSupports));
      expect(twin, `static ${d.prop} before the @supports block`).toBeDefined();
      expect(twin!.value).not.toContain("color-mix(");
      expect(sameColors(twin!.value, want, lookup)).toBeNull();
    } else {
      expect(d.path.some(isMixSupports)).toBe(false);
      const before = decls.filter((o) => o.block === d.block && o.prop === d.prop && o.index < d.index && !o.value.includes("color-mix("));
      const twin = before[before.length - 1];
      expect(twin, `a static ${d.prop} before the color-mix() one in the same rule`).toBeDefined();
      expect(sameColors(twin.value, want, lookup)).toBeNull();
    }
  });
});

describe("overflow: clip (Safari < 16 ignores it)", () => {
  // Lightning CSS drops an `overflow: hidden` written before the clip (its targets know clip), so it is restated in
  // `@supports not (overflow: clip)`.
  const decls = [...byFile.values()].flat();
  const fallbacks = decls.filter((d) => d.path.includes("@supports not (overflow: clip)") && d.prop.startsWith("overflow") && d.value === "hidden");
  const clipped = decls.filter((d) => /^overflow(-[xy])?$/.test(d.prop) && d.value === "clip");

  it.each(clipped.map((d) => [`${d.file} ${keyOf(d)} ${d.prop}`, d] as const))("%s has a hidden fallback", (_name, d) => {
    const sel = d.path[d.path.length - 1].replace(/\s+/g, "");
    const before = decls.filter((o) => o.block === d.block && o.prop === d.prop && o.index < d.index).pop();
    const restated = fallbacks.some((o) => o.file === d.file && o.path[o.path.length - 1].replace(/\s+/g, "").split(",").some((x) => sel.split(",").includes(x)));
    expect(before?.value === "hidden" || restated).toBe(true);
  });
});
