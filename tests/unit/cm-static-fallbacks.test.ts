import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Safari/iOS before 16.2 has no color-mix(). globals.css therefore defines every --cm-* tint twice: a static
 * rgba()/hex value first, then the color-mix() definition inside `@supports (color: color-mix(...))`.
 * This test recomputes each static value from its color-mix() (sRGB, as the browser does) so the two never drift.
 */
const css = readFileSync("app/globals.css", "utf8");

type Rgba = { rgb: [number, number, number]; a: number };

const chan: Record<string, string> = {};
for (const m of css.matchAll(/(--chan-[a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) chan[m[1]] ??= m[2].toLowerCase();

// --chan-*-rgb (space-separated channels, used by the Tailwind opacity fallbacks) must equal the hex tokens.
describe("--chan-*-rgb channels", () => {
  const rgbVars = [...css.matchAll(/(--chan-[a-z0-9-]+)-rgb:\s*(\d+) (\d+) (\d+);/g)];
  it("exist for the colours the opacity fallbacks use", () => {
    expect(rgbVars.map((m) => m[1]).sort()).toEqual(["--chan-blue", "--chan-blue-soft", "--chan-ink", "--chan-surface"]);
  });
  it.each(rgbVars.map((m) => [m[1], m.slice(2, 5).map(Number)] as const))("%s-rgb equals its hex", (name, channels) => {
    const h = chan[name];
    expect(h).toBeDefined();
    expect(channels).toEqual([1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  });
});

function hex(h: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function splitTop(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  parts.push(cur.trim());
  return parts;
}

function mixer(known: Record<string, Rgba>) {
  const resolve = (token: string): Rgba => {
    const v = token.match(/^var\((--[a-z0-9-]+)(?:,[^)]*)?\)$/i);
    if (v) {
      if (chan[v[1]]) return { rgb: hex(chan[v[1]]), a: 1 };
      // A mix may blend with another --cm-* token (the *-wc-* ones do); it must exist on :root, where they are defined.
      if (known[v[1]]) return known[v[1]];
      throw new Error(`unknown variable ${v[1]}`);
    }
    if (token === "white") return { rgb: [255, 255, 255], a: 1 };
    if (token === "black") return { rgb: [0, 0, 0], a: 1 };
    if (token === "transparent") return { rgb: [0, 0, 0], a: 0 };
    if (/^#[0-9a-f]{6}$/i.test(token)) return { rgb: hex(token), a: 1 };
    throw new Error(`unknown colour ${token}`);
  };
  return (expr: string): Rgba => {
    const [space, x, y] = splitTop(expr.replace(/^color-mix\(/, "").replace(/\)$/, ""));
    expect(space).toBe("in srgb");
    const arg = (s: string) => {
      const m = s.match(/^(.*?)(?:\s+(\d+(?:\.\d+)?)%)?$/)!;
      return [m[1], m[2] === undefined ? undefined : Number(m[2])] as const;
    };
    const [a, pa0] = arg(x);
    const [b, pb0] = arg(y);
    const pa = pa0 ?? (pb0 === undefined ? 50 : 100 - pb0);
    const pb = pb0 ?? 100 - pa;
    const sum = pa + pb;
    const A = resolve(a);
    const B = resolve(b);
    const wa = pa / sum;
    const wb = pb / sum;
    const alpha = A.a * wa + B.a * wb;
    const rgb = [0, 1, 2].map((i) => (alpha === 0 ? 0 : (A.rgb[i] * A.a * wa + B.rgb[i] * B.a * wb) / alpha)) as Rgba["rgb"];
    return { rgb, a: alpha * Math.min(1, sum / 100) };
  };
}

function parseStatic(value: string): Rgba {
  const h = value.match(/^#([0-9a-f]{6})$/i);
  if (h) return { rgb: hex(value), a: 1 };
  const m = value.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (!m) throw new Error(`not a static colour: ${value}`);
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: Number(m[4]) };
}

/** The declarations of the first `<selector> {` block at or after `from`. */
function declarations(selector: string, from: number): Map<string, string> {
  const start = css.indexOf(`${selector} {`, from);
  expect(start).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf("}", start));
  return new Map([...body.matchAll(/(--cm-[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const SUPPORTS = "@supports (color: color-mix(in srgb, red 50%, blue))";

describe.each([":root", ".tip-gate-surface"])("static --cm-* fallbacks on %s", (selector) => {
  const staticBlock = declarations(selector, css.indexOf("Tints and blends of the --chan-* tokens"));
  const mixed = declarations(selector, css.indexOf(SUPPORTS, css.indexOf(`${selector} {`, css.indexOf("Tints and blends"))));

  it("defines every tint both ways, the static value before the @supports block", () => {
    expect(mixed.size).toBeGreaterThan(0);
    expect([...staticBlock.keys()].sort()).toEqual([...mixed.keys()].sort());
    for (const value of staticBlock.values()) expect(value).not.toContain("color-mix(");
    for (const value of mixed.values()) expect(value).toMatch(/^color-mix\(/);
  });

  it("matches what color-mix() computes (within rounding)", () => {
    const known: Record<string, Rgba> = {};
    const mix = mixer(known);
    // Twice, so mixes that reference another --cm-* (through a runtime variable) resolve.
    for (let pass = 0; pass < 2; pass++) {
      for (const [name, expr] of mixed) {
        try {
          known[name] = mix(expr);
        } catch (error) {
          if (pass === 1) throw error;
        }
      }
    }
    for (const [name, expr] of mixed) {
      const want = mix(expr);
      const got = parseStatic(staticBlock.get(name)!);
      want.rgb.forEach((channel, i) => expect(Math.abs(got.rgb[i] - channel), `${name} channel ${i}`).toBeLessThanOrEqual(0.5 + 1e-9));
      expect(Math.abs(got.a - want.a), `${name} alpha`).toBeLessThan(0.001);
    }
  });
});
