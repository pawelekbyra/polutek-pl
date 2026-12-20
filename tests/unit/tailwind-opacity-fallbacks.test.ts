import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A Tailwind colour class with an opacity modifier on a var() colour (bg-[var(--chan-blue)]/20, bg-muted/50) compiles
 * to color-mix(). Its fallback for Safari/iOS before 16.2 is the unmixed colour, so globals.css restates each class
 * in `@supports not (color: color-mix(...))`. This test finds every such class in the source and checks its rule.
 */
const css = readFileSync("app/globals.css", "utf8");
const block = css.slice(css.indexOf("@supports not (color: color-mix(in lab, red, red)) {", css.indexOf("Colour classes with an opacity modifier")));
const rules = [...block.matchAll(/^\s*(\.[^{\n]+?)\s*\{\s*([a-z-]+):\s*([^;]+);\s*\}/gm)].map((m) => ({ selector: m[1], prop: m[2], value: m[3] }));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name === ".next") return [];
    return statSync(p).isDirectory() ? sourceFiles(p) : /\.(tsx?|css)$/.test(name) ? [p.replace(/\\/g, "/")] : [];
  });
}

const escapeClass = (c: string) => c.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
const SHADCN = "background|foreground|card|card-foreground|popover|popover-foreground|primary|primary-foreground|secondary|secondary-foreground|muted|muted-foreground|accent|accent-foreground|destructive|border|input|ring";
const CHAN = "--chan-blue|--chan-blue-soft|--chan-ink|--chan-surface";
const PROP: Record<string, string> = { bg: "background-color", border: "border-color", ring: "--tw-ring-color", text: "color" };
// [variants:]utility-colour/alpha, colour = [var(--chan-x)] or a shadcn token
const CLASS = new RegExp(`(?<![\\w\\[-])((?:[\\w\\[\\]=-]+:)*)(bg|border|ring|text)-(?:\\[var\\((${CHAN})\\)\\]|(${SHADCN}))\\/(\\d{1,3})(?![\\w.])`, "g");

const used = new Map<string, { prefix: string; token: string; chan: boolean; alpha: number }>();
for (const file of [...sourceFiles("app"), ...sourceFiles("components"), ...sourceFiles("lib")].filter((f) => f !== "app/globals.css")) {
  for (const m of readFileSync(file, "utf8").matchAll(CLASS)) {
    const [whole, variants, prefix, chan, shadcn, pct] = m;
    used.set(whole, { prefix, token: chan ?? shadcn, chan: Boolean(chan), alpha: Number(pct) / 100 });
  }
}

describe("opacity-modified colour classes have a Safari < 16.2 rule", () => {
  it("finds the classes and the rules", () => {
    expect(used.size).toBeGreaterThan(20);
    expect(rules.length).toBeGreaterThan(20);
  });

  it.each([...used])("%s", (cls, info) => {
    const rule = rules.find((r) => r.selector.startsWith(`.${escapeClass(cls)}`) && /^([:[]|$)/.test(r.selector.slice(escapeClass(cls).length + 1)));
    expect(rule, `add a rule for ${cls} to the "Colour classes with an opacity modifier" block of app/globals.css`).toBeDefined();
    expect(rule!.prop).toBe(PROP[info.prefix]);
    const v = rule!.value.replace(/\s+/g, " ");
    const alpha = Number(v.match(/\/ ([\d.]+)\)$/)?.[1]);
    expect(alpha).toBeCloseTo(info.alpha, 5);
    expect(v.startsWith(info.chan ? `rgb(var(${info.token}-rgb) /` : `hsl(var(--${info.token}) /`)).toBe(true);
  });
});
