/**
 * Helpers for the old-Safari colour tests: a small CSS declaration scanner and a colour-mix() evaluator (sRGB,
 * as the browser computes it) used to check that every static fallback equals the colour it stands in for.
 */
export type Rgba = { rgb: [number, number, number]; a: number };

export function hexToRgb(h: string): [number, number, number] {
  const full = h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h;
  return [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

export function splitTop(s: string): string[] {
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

/** Index of the `)` that closes the `(` at `open`. */
export function closingParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    if (s[i] === ")" && --depth === 0) return i;
  }
  throw new Error(`unbalanced parenthesis in ${s}`);
}

export type VarLookup = (name: string) => string | undefined;

/** A colour token: #hex, rgb()/rgba(), keyword, var(--x, fallback) or color-mix(in srgb, ...). */
export function parseColor(token: string, lookup: VarLookup): Rgba {
  const t = token.trim();
  const v = t.match(/^var\((--[a-z0-9-]+)\s*(?:,\s*([\s\S]+))?\)$/i);
  if (v) {
    const value = lookup(v[1]) ?? v[2];
    if (value === undefined) throw new Error(`unknown variable ${v[1]}`);
    return parseColor(value, lookup);
  }
  if (t === "white") return { rgb: [255, 255, 255], a: 1 };
  if (t === "black") return { rgb: [0, 0, 0], a: 1 };
  if (t === "transparent") return { rgb: [0, 0, 0], a: 0 };
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t)) return { rgb: hexToRgb(t.toLowerCase()), a: 1 };
  const f = t.match(/^rgba?\(([^)]*)\)$/i);
  if (f) {
    const n = f[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { rgb: [n[0], n[1], n[2]], a: n[3] ?? 1 };
  }
  if (t.startsWith("color-mix(")) return mixColors(t, lookup);
  throw new Error(`unknown colour ${t}`);
}

export function mixColors(expr: string, lookup: VarLookup): Rgba {
  const [space, x, y] = splitTop(expr.trim().replace(/^color-mix\(/, "").replace(/\)$/, ""));
  if (space !== "in srgb") throw new Error(`only "in srgb" is supported: ${expr}`);
  const arg = (s: string) => {
    const m = s.match(/^([\s\S]*?)(?:\s+(\d+(?:\.\d+)?)%)?$/)!;
    return [m[1], m[2] === undefined ? undefined : Number(m[2])] as const;
  };
  const [a, pa0] = arg(x);
  const [b, pb0] = arg(y);
  const pa = pa0 ?? (pb0 === undefined ? 50 : 100 - pb0);
  const pb = pb0 ?? 100 - pa;
  const sum = pa + pb;
  const A = parseColor(a, lookup);
  const B = parseColor(b, lookup);
  const wa = pa / sum;
  const wb = pb / sum;
  const alpha = A.a * wa + B.a * wb;
  const rgb = [0, 1, 2].map((i) => (alpha === 0 ? 0 : (A.rgb[i] * A.a * wa + B.rgb[i] * B.a * wb) / alpha)) as Rgba["rgb"];
  return { rgb, a: alpha * Math.min(1, sum / 100) };
}

export function formatRgba(c: Rgba): string {
  const [r, g, b] = c.rgb.map((x) => Math.round(x));
  const a = Number(c.a.toFixed(3));
  if (a === 1) return `#${[r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** The value with every color-mix(...) replaced by the rgba()/hex it computes to. */
export function resolveColorMixes(value: string, lookup: VarLookup): string {
  let out = value;
  for (let i = out.indexOf("color-mix("); i >= 0; i = out.indexOf("color-mix(")) {
    const end = closingParen(out, i + "color-mix".length);
    out = out.slice(0, i) + formatRgba(mixColors(out.slice(i, end + 1), lookup)) + out.slice(end + 1);
  }
  return out;
}

const COLOR_LITERAL = /rgba?\([^)]*\)|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi;

/** Same declaration shape, and every colour within rounding of its counterpart. */
export function sameColors(a: string, b: string, lookup: VarLookup): string | null {
  const shape = (s: string) => s.replace(COLOR_LITERAL, "§").replace(/\s+/g, " ").trim();
  if (shape(a) !== shape(b)) return `shape differs: "${a}" vs "${b}"`;
  const ca = a.match(COLOR_LITERAL) ?? [];
  const cb = b.match(COLOR_LITERAL) ?? [];
  for (let i = 0; i < ca.length; i++) {
    const x = parseColor(ca[i], lookup);
    const y = parseColor(cb[i], lookup);
    if (x.rgb.some((c, k) => Math.abs(c - y.rgb[k]) > 0.5 + 1e-9) || Math.abs(x.a - y.a) >= 0.001) {
      return `${ca[i]} vs ${cb[i]}`;
    }
  }
  return null;
}

export type Declaration = {
  file: string;
  /** Selectors / at-rule preludes of the enclosing blocks, outermost first. */
  path: string[];
  /** Unique per `{ ... }` instance, so two rules with the same selector are told apart. */
  block: number;
  prop: string;
  value: string;
  index: number;
};

/** Every declaration of a stylesheet, in source order (comments removed). */
export function declarationsOf(file: string, source: string): Declaration[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length));
  const out: Declaration[] = [];
  const stack: { sel: string; id: number }[] = [];
  let nextId = 0;
  let start = 0;
  let paren = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    if (paren > 0) continue;
    if (ch === "{") {
      stack.push({ sel: css.slice(start, i).replace(/\s+/g, " ").trim(), id: nextId++ });
      start = i + 1;
    } else if (ch === ";" || ch === "}") {
      const text = css.slice(start, i).trim();
      const colon = text.indexOf(":");
      if (text && colon > 0 && stack.length) {
        out.push({
          file,
          path: stack.map((s) => s.sel),
          block: stack[stack.length - 1].id,
          prop: text.slice(0, colon).trim(),
          value: text.slice(colon + 1).trim(),
          index: start,
        });
      }
      if (ch === "}") stack.pop();
      start = i + 1;
    }
  }
  return out;
}
