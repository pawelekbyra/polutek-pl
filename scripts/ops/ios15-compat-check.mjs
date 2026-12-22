#!/usr/bin/env node
/**
 * Static iOS 15 / Safari 15.4 compatibility check of a PRODUCTION BUILD (not of the sources).
 *
 * Playwright WebKit on Windows cannot reproduce an iPhone 7 (iOS 15.8), so this scans what is really shipped:
 * `.next/static/**` (*.js, *.css) and, when present, the prerendered HTML under `.next/server/app`
 * (inline <style>/<script>). It reports syntax, CSS and Web API features newer than the target Safari.
 *
 * Usage:
 *   npm run ops:ios15-check                      # scans .next/static + .next/server/app/**.html
 *   node scripts/ops/ios15-compat-check.mjs <dir|file>...   # any directory (e.g. a downloaded production bundle)
 *   options: --target=15.4  --allowlist=<file>  --verbose (list every hit)  --json  --no-html  --warn-as-fail
 * Exit code: 1 when there is at least one FAIL, 2 when there is nothing to scan, otherwise 0.
 *
 * Classes:  FAIL = feature newer than the target with no fallback we can see;
 *           WARN = used, but guarded (@supports / @container / an earlier static declaration of the same property /
 *                  a typeof or `in` check in the same file) or the feature only degrades visually (`degrades`).
 * Known-safe cases live in scripts/ops/ios15-compat-allowlist.json (each entry has a mandatory `reason`).
 * Docs: docs/operations/IOS15-COMPAT-CHECK.md. The colour fallbacks themselves are asserted by the unit tests
 * (css-color-mix-fallbacks, cm-static-fallbacks, tailwind-opacity-fallbacks); this script only checks the compiled output.
 *
 * Polyfills: Next ships core-js style polyfills (`polyfills-*.js`, `polyfill-nomodule`) only to browsers WITHOUT
 * <script type=module> support. Safari 15 supports modules, so it gets NO polyfills: every API used must exist natively.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as acorn from 'acorn';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// ---------------------------------------------------------------------------------------------------------------
// Rule tables. `min` = first Safari (iOS Safari has the same number) that supports the feature; sources: caniuse /
// MDN browser-compat-data / WebKit release notes. A rule is reported only when min > target.
// ---------------------------------------------------------------------------------------------------------------

/** JS syntax is checked structurally in scanJs (AST), the versions are listed here for the report and for --target. */
const SYNTAX = {
  'regex-lookbehind': { min: 16.4, note: 'regex lookbehind (?<= (?<!' },
  'class-static-block': { min: 16.4, note: 'class static { } block' },
  'regex-v-flag': { min: 17.0, note: 'regex /v flag' },
  'regex-modifiers': { min: 18.3, note: 'regex modifiers (?i:...)' },
  'import-attributes': { min: 17.2, note: 'import ... with { type }' },
  // Top-level await (15.0), `#x in obj` (15.0), private methods (15.0), class fields (14.1), `??=` (14.0), numeric
  // separators (13.0), optional catch binding (11.1), import.meta (11.1), dynamic import (11.1), regex `d` flag (15.0):
  // all below 15.4, deliberately not reported.
};

/** Web APIs. kind: 'member' = `.name` used, 'static' = `Obj.name`, 'global' = bare identifier. */
const API_RULES = [
  { id: 'api-toSorted', kind: 'member', name: 'toSorted', min: 16.0 },
  { id: 'api-toReversed', kind: 'member', name: 'toReversed', min: 16.0 },
  { id: 'api-toSpliced', kind: 'member', name: 'toSpliced', min: 16.0 },
  { id: 'api-isWellFormed', kind: 'member', name: 'isWellFormed', min: 16.4 },
  { id: 'api-toWellFormed', kind: 'member', name: 'toWellFormed', min: 16.4 },
  { id: 'api-Array.fromAsync', kind: 'static', obj: 'Array', name: 'fromAsync', min: 16.4 },
  { id: 'api-Object.groupBy', kind: 'static', obj: 'Object', name: 'groupBy', min: 17.4 },
  { id: 'api-Map.groupBy', kind: 'static', obj: 'Map', name: 'groupBy', min: 17.4 },
  { id: 'api-Promise.withResolvers', kind: 'static', obj: 'Promise', name: 'withResolvers', min: 17.4 },
  { id: 'api-Promise.try', kind: 'static', obj: 'Promise', name: 'try', min: 18.2 },
  { id: 'api-AbortSignal.timeout', kind: 'static', obj: 'AbortSignal', name: 'timeout', min: 16.0 },
  { id: 'api-AbortSignal.any', kind: 'static', obj: 'AbortSignal', name: 'any', min: 17.4 },
  { id: 'api-URL.canParse', kind: 'static', obj: 'URL', name: 'canParse', min: 17.0 },
  { id: 'api-Atomics.waitAsync', kind: 'static', obj: 'Atomics', name: 'waitAsync', min: 16.4 },
  { id: 'api-isSubsetOf', kind: 'member', name: 'isSubsetOf', min: 17.0 },
  { id: 'api-isSupersetOf', kind: 'member', name: 'isSupersetOf', min: 17.0 },
  { id: 'api-isDisjointFrom', kind: 'member', name: 'isDisjointFrom', min: 17.0 },
  { id: 'api-symmetricDifference', kind: 'member', name: 'symmetricDifference', min: 17.0 },
  { id: 'api-showPopover', kind: 'member', name: 'showPopover', min: 17.0 },
  { id: 'api-checkVisibility', kind: 'member', name: 'checkVisibility', min: 17.4 },
  { id: 'api-startViewTransition', kind: 'member', name: 'startViewTransition', min: 18.0 },
  { id: 'api-requestIdleCallback', kind: 'global', name: 'requestIdleCallback', min: 99 }, // Safari has none (as of 18)
  { id: 'api-Intl.DurationFormat', kind: 'static', obj: 'Intl', name: 'DurationFormat', min: 18.4 },
  // At/findLast/findLastIndex/hasOwn/structuredClone/randomUUID (15.4), replaceAll (13.1), flat/flatMap (12) are fine
  // on a >= 15.4 target and only matter with a lower --target.
  { id: 'api-at', kind: 'member', name: 'at', min: 15.4, generic: true },
  { id: 'api-findLast', kind: 'member', name: 'findLast', min: 15.4 },
  { id: 'api-findLastIndex', kind: 'member', name: 'findLastIndex', min: 15.4 },
  { id: 'api-Object.hasOwn', kind: 'static', obj: 'Object', name: 'hasOwn', min: 15.4 },
  { id: 'api-structuredClone', kind: 'global', name: 'structuredClone', min: 15.4 },
  { id: 'api-randomUUID', kind: 'member', name: 'randomUUID', min: 15.4 },
  { id: 'api-replaceAll', kind: 'member', name: 'replaceAll', min: 13.1, generic: true },
];

/** DOM property / attribute keys passed through object literals (React props). `degrades`: only loses behaviour. */
const PROP_RULES = [
  { id: 'attr-inert', key: 'inert', min: 15.5, degrades: true, note: '`inert` attribute (Safari 15.5+); without it content stays focusable' },
  { id: 'attr-popover', key: 'popover', min: 17.0, degrades: true, note: 'popover attribute' },
];
const EVENT_RULES = [{ id: 'event-scrollend', event: 'scrollend', min: 26.2, degrades: true }];

/** Declaration-level CSS features. `fb: true` = an earlier same-property declaration / @supports counts as a fallback. */
const CSS_VALUE_RULES = [
  { id: 'css-color-mix', re: /\bcolor-mix\(/i, min: 16.2, fb: true, probe: /color-mix/i, note: 'color-mix()' },
  { id: 'css-container-units', re: /(?<![\w-])-?\d*\.?\d+(?:cqw|cqh|cqi|cqb|cqmin|cqmax)\b/i, min: 16.0, fb: true, probe: /\d(?:cqw|cqh|cqi|cqb|cqmin|cqmax)/i, note: 'container query units (cqi, cqw...)' },
  { id: 'css-gradient-colorspace', re: /(?<!color-mix\(\s*)\bin\s+(?:oklab|oklch|srgb-linear|srgb|hsl|hwb|lab|lch|display-p3|xyz(?:-d50|-d65)?)\b/i, min: 16.2, fb: true, probe: /gradient|oklab/i, note: 'gradient interpolation "in <colorspace>"' },
  { id: 'css-light-dark', re: /\blight-dark\(/i, min: 17.5, fb: true, note: 'light-dark()' },
  { id: 'css-oklab-oklch', re: /\b(?:oklab|oklch)\(/i, min: 15.4, fb: true, note: 'oklab()/oklch()' },
  { id: 'css-lab-lch', re: /\b(?:lab|lch|hwb)\(/i, min: 15.0, fb: true, note: 'lab()/lch()/hwb()' },
  { id: 'css-subgrid', re: /\bsubgrid\b/i, props: /^grid-template-(?:rows|columns)$/i, min: 16.0, fb: true, note: 'subgrid' },
  { id: 'css-calc-size', re: /\b(?:calc-size|anchor|anchor-size)\(/i, min: 26.0, fb: true, note: 'calc-size()/anchor()' },
  { id: 'css-text-wrap-balance', re: /\b(?:balance|pretty|stable)\b/i, props: /^text-wrap(?:-style)?$/i, min: 17.5, degrades: true, note: 'text-wrap: balance/pretty (17.5 / 26)' },
  { id: 'css-overflow-clip', re: /\bclip\b/i, props: /^overflow(?:-x|-y)?$/i, min: 16.0, fb: true, probe: /overflow\s*:\s*clip/i, note: 'overflow: clip' },
  { id: 'css-dvh-ok', re: /\d(?:dvh|svh|lvh|dvw|svw|lvw)\b/i, min: 15.4, fb: true, note: 'dvh/svh/lvh' },
];
const CSS_PROP_RULES = [
  { id: 'css-container-props', props: /^(?:container|container-type|container-name)$/i, min: 16.0, degrades: true, note: 'container-type/-name (needed by @container, which is dropped too)' },
  { id: 'css-field-sizing', props: /^field-sizing$/i, min: 26.2, degrades: true },
  { id: 'css-text-wrap-mode', props: /^text-wrap-mode$/i, min: 17.4, degrades: true },
  { id: 'css-transition-behavior', props: /^transition-behavior$/i, min: 17.4, degrades: true },
  { id: 'css-scroll-timeline', props: /^(?:animation-timeline|scroll-timeline|view-timeline)(?:-name|-axis)?$/i, min: 26.0, degrades: true },
  { id: 'css-view-transition', props: /^view-transition-(?:name|class)$/i, min: 18.0, degrades: true },
  { id: 'css-anchor', props: /^(?:anchor-name|position-anchor|position-area|position-try-fallbacks)$/i, min: 26.0, degrades: true },
  { id: 'css-scrollbar', props: /^scrollbar-(?:width|color|gutter)$/i, min: 18.2, degrades: true },
  { id: 'css-content-visibility', props: /^content-visibility$/i, min: 18.0, degrades: true },
  { id: 'css-text-box', props: /^text-box(?:-trim|-edge)?$/i, min: 18.2, degrades: true },
  { id: 'css-overscroll', props: /^overscroll-behavior(?:-x|-y)?$/i, min: 16.0, degrades: true },
  { id: 'css-font-face-metrics', props: /^(?:size-adjust|ascent-override|descent-override|line-gap-override)$/i, min: 17.0, degrades: true, note: '@font-face metric overrides (next/font fallback)' },
  { id: 'css-backdrop-filter-unprefixed', props: /^backdrop-filter$/i, min: 18.0, prefix: '-webkit-backdrop-filter', note: 'unprefixed backdrop-filter needs -webkit- in the same block' },
  { id: 'css-user-select-unprefixed', props: /^user-select$/i, min: 99, prefix: '-webkit-user-select', degrades: true, note: 'user-select needs -webkit- on Safari' },
  { id: 'css-hyphens-unprefixed', props: /^hyphens$/i, min: 17.0, prefix: '-webkit-hyphens', degrades: true, note: 'hyphens needs -webkit- before Safari 17' },
];
const CSS_AT_RULES = [
  { id: 'css-at-container', re: /^@container\b/i, min: 16.0, degrades: true, note: '@container (whole rule is dropped; base style must work without it)' },
  { id: 'css-at-property', re: /^@property\b/i, min: 16.4, degrades: true, note: '@property' },
  { id: 'css-at-starting-style', re: /^@starting-style\b/i, min: 17.5, degrades: true },
  { id: 'css-at-scope', re: /^@scope\b/i, min: 17.4, degrades: true },
  { id: 'css-at-view-transition', re: /^@view-transition\b/i, min: 18.2, degrades: true },
  { id: 'css-at-position-try', re: /^@position-try\b/i, min: 26.0, degrades: true },
  { id: 'css-at-layer', re: /^@layer\b/i, min: 15.4, degrades: false },
  // Media query range syntax: the whole @media is dropped by older Safari ("not all").
  { id: 'css-media-range', re: /^@media\b[^{]*\(\s*(?:[a-z-]+\s*[<>]=?\s*[\d.]|[\d.]+[a-z%]*\s*[<>]=?\s*[a-z-]+)/i, min: 16.4, degrades: false, note: '@media range syntax (width >= 40rem)' },
];
const CSS_SELECTOR_RULES = [
  { id: 'css-sel-popover-open', re: /(?<!\\):popover-open\b/, min: 17.0 },
  { id: 'css-sel-modal', re: /(?<!\\):modal\b/, min: 15.6 },
  { id: 'css-sel-user-valid', re: /(?<!\\):user-(?:valid|invalid)\b/, min: 16.5 },
  { id: 'css-sel-dir', re: /(?<!\\):dir\(/, min: 16.4 },
  { id: 'css-sel-details-content', re: /::details-content\b/, min: 18.4 },
  { id: 'css-sel-view-transition', re: /::view-transition/, min: 18.0 },
  { id: 'css-sel-open', re: /(?<!\\):open\b/, min: 26.0 },
  // :has() 15.4, :is()/:where() 14, :focus-visible 15.4, ::backdrop 15.4, @layer 15.4: fine for the default target.
];

// ---------------------------------------------------------------------------------------------------------------

function parseArgs(argv) {
  const o = { paths: [], target: null, allowlist: null, verbose: false, json: false, html: true, warnAsFail: false };
  for (const a of argv) {
    if (a.startsWith('--target=')) o.target = Number(a.slice(9));
    else if (a.startsWith('--allowlist=')) o.allowlist = a.slice(12);
    else if (a === '--verbose') o.verbose = true;
    else if (a === '--json') o.json = true;
    else if (a === '--no-html') o.html = false;
    else if (a === '--warn-as-fail') o.warnAsFail = true;
    else if (a === '--help' || a === '-h') {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
      process.exit(0);
    } else if (a.startsWith('--')) {
      console.error(`unknown option ${a}`);
      process.exit(2);
    } else o.paths.push(a);
  }
  return o;
}

/** Lowest safari / ios_saf version from package.json "browserslist" (fallback 15.4). */
function targetFromPackageJson() {
  try {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const vals = (pkg.browserslist ?? [])
      .map((q) => String(q).match(/^(?:safari|ios_saf)\s*>=\s*([\d.]+)/i))
      .filter(Boolean)
      .map((m) => Number(m[1]));
    return vals.length ? Math.min(...vals) : 15.4;
  } catch {
    return 15.4;
  }
}

function walk(p, out = []) {
  const st = statSync(p);
  if (st.isFile()) {
    out.push(p);
    return out;
  }
  for (const e of readdirSync(p, { withFileTypes: true })) {
    const full = path.join(p, e.name);
    if (e.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** line/column/byte offset lookup for a text. */
function locator(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (idx) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= idx) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, col: idx - starts[lo] + 1, byte: Buffer.byteLength(text.slice(0, idx)) };
  };
}

function snippet(text, idx, len = 90) {
  const from = Math.max(0, idx - 30);
  return text.slice(from, from + len).replace(/\s+/g, ' ');
}

// ---------------------------------------------------------------------------------------------------------------
// Findings
// ---------------------------------------------------------------------------------------------------------------
class Findings {
  constructor(target) {
    this.target = target;
    this.items = [];
    /** Texts of every `@supports not (...)` in the scanned CSS: Tailwind `not-supports-[...]` and hand-written fallbacks. */
    this.probes = new Set();
  }
  add(f) {
    this.items.push(f);
  }
}

function makeReporter(findings, file, text, base = 0) {
  const loc = locator(text);
  return (rule, severity, idx, extra = {}) => {
    if (rule.min <= findings.target) return;
    const pos = loc(base + idx);
    findings.add({
      file,
      rule: rule.id,
      severity: rule.degrades && severity === 'FAIL' ? 'WARN' : severity,
      min: rule.min,
      note: rule.note ?? rule.id,
      reason: extra.reason ?? '',
      snippet: snippet(text, base + idx),
      ...pos,
    });
  };
}

// ---------------------------------------------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------------------------------------------
function blankComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

/**
 * Walks a stylesheet and calls `onPrelude(prelude, index, frames)` per block and `onDecl(decl, frame, frames)` per
 * declaration. `frames` is the stack of enclosing blocks (outermost first).
 */
function walkCss(src, onPrelude, onDecl) {
  const css = blankComments(src);
  const stack = [];
  let start = 0;
  let paren = 0;
  let quote = '';
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') paren++;
    else if (ch === ')') paren--;
    if (paren > 0) continue;
    if (ch === '{') {
      const prelude = css.slice(start, i).trim();
      const frame = { prelude, index: start + (css.slice(start, i).length - css.slice(start, i).trimStart().length), decls: [], at: prelude.startsWith('@') };
      onPrelude(prelude, frame.index, stack);
      stack.push(frame);
      start = i + 1;
    } else if (ch === ';' || ch === '}') {
      const raw = css.slice(start, i);
      const text = raw.trim();
      const colon = text.indexOf(':');
      if (text && colon > 0 && stack.length && !text.startsWith('@')) {
        const lead = raw.length - raw.trimStart().length;
        const decl = { prop: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim(), index: start + lead };
        const frame = stack[stack.length - 1];
        onDecl(decl, frame, stack);
        frame.decls.push(decl);
      } else if (text.startsWith('@') && stack.length === 0) {
        onPrelude(text, start + (raw.length - raw.trimStart().length), stack);
      }
      if (ch === '}') stack.pop();
      start = i + 1;
    }
  }
}

function scanCss(findings, file, text, { base = 0, whole = text } = {}) {
  const report = makeReporter(findings, file, whole, base);
  const target = findings.target;

  const guardOf = (stack) => {
    for (const f of stack) {
      if (/^@supports\b/i.test(f.prelude) && !/^@supports\s+not\b/i.test(f.prelude)) return `inside ${f.prelude.slice(0, 70)}`;
    }
    for (const f of stack) if (/^@container\b/i.test(f.prelude)) return 'inside @container (dropped by old Safari)';
    return null;
  };

  const inKeyframes = (stack) => stack.some((f) => /^@(?:-webkit-)?keyframes\b/i.test(f.prelude));

  walkCss(
    text,
    (prelude, index, stack) => {
      if (!prelude) return;
      if (prelude.startsWith('@')) {
        for (const r of CSS_AT_RULES) {
          if (!r.re.test(prelude)) continue;
          if (r.id === 'css-media-range') {
            const g = guardOf(stack);
            report(r, g ? 'WARN' : 'FAIL', index, { reason: g ?? 'media query is dropped on old Safari: those styles never apply' });
          } else report(r, 'WARN', index, { reason: 'rule is ignored on old Safari' });
        }
      } else {
        for (const r of CSS_SELECTOR_RULES) if (r.re.test(prelude)) report({ ...r, degrades: true }, 'FAIL', index, { reason: 'unsupported pseudo drops the whole rule' });
      }
      // Native CSS nesting (Safari 16.5; relaxed nesting 17.2): a block inside a style rule.
      const parent = stack[stack.length - 1];
      if (parent && !parent.at && !inKeyframes(stack)) {
        report({ id: 'css-nesting', min: 16.5, note: 'native CSS nesting inside a style rule' }, guardOf(stack) ? 'WARN' : 'FAIL', index, { reason: guardOf(stack) ?? `nested in ${parent.prelude.slice(0, 60)}` });
      }
    },
    (decl, frame, stack) => {
      const { prop, value } = decl;
      const guard = guardOf(stack);
      // An earlier declaration of the same property, or of its shorthand (text-decoration for text-decoration-color), is the static fallback.
      const bare = (x) => x.toLowerCase().replace(/^-webkit-/, '');
      const earlier = (pred) => frame.decls.some((d) => (bare(d.prop) === bare(prop) || bare(prop).startsWith(`${bare(d.prop)}-`)) && pred(d.value));
      for (const r of CSS_VALUE_RULES) {
        if (r.props && !r.props.test(prop)) continue;
        if (!r.re.test(value)) continue;
        if (r.min <= target) continue;
        if (r.degrades) {
          report(r, 'WARN', decl.index, { reason: 'degrades visually only' });
          continue;
        }
        const fallback = earlier((v) => !r.re.test(v));
        if (guard) report(r, 'WARN', decl.index, { reason: guard });
        else if (fallback) report(r, 'WARN', decl.index, { reason: 'static fallback declared earlier in the same block' });
        else if (r.probe && [...findings.probes].some((p) => r.probe.test(p))) report(r, 'WARN', decl.index, { reason: 'a global `@supports not (...)` fallback for this feature exists in the build (not verified per selector)' });
        else report(r, 'FAIL', decl.index, { reason: `${prop}: ${value.slice(0, 80)}` });
      }
      for (const r of CSS_PROP_RULES) {
        if (!r.props.test(prop) || r.min <= target) continue;
        if (r.prefix) {
          const hasPrefixed = frame.decls.some((d) => d.prop.toLowerCase() === r.prefix);
          // declarations are walked in order; the prefixed one may also come after: look at the block text lazily
          const laterPrefixed = hasPrefixed || new RegExp(`${r.prefix}\\s*:`, 'i').test(text.slice(decl.index, decl.index + 400));
          if (laterPrefixed) report(r, 'WARN', decl.index, { reason: `${r.prefix} present` });
          else report(r, r.degrades ? 'WARN' : 'FAIL', decl.index, { reason: `no ${r.prefix} in the same block` });
        } else report(r, 'WARN', decl.index, { reason: 'property ignored by old Safari' });
      }
      // Custom properties holding a gradient colour space (Tailwind's --tw-gradient-position) are covered by the value rule.
    },
  );
}

// ---------------------------------------------------------------------------------------------------------------
// JS
// ---------------------------------------------------------------------------------------------------------------
/** Unescaped lookbehind in a regex source (ignores `\(?<=` and character classes). */
function hasLookbehind(src) {
  let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') i++;
    else if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (!inClass && c === '(' && src[i + 1] === '?' && src[i + 2] === '<' && (src[i + 3] === '=' || src[i + 3] === '!')) return true;
  }
  return false;
}
const hasModifiers = (src) => /(?<!\\)\(\?[imsx-]+:/.test(src);

function parseJs(src) {
  const opts = { ecmaVersion: 'latest', allowHashBang: true, allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true };
  try {
    return { ast: acorn.parse(src, { ...opts, sourceType: 'module' }) };
  } catch (e1) {
    try {
      return { ast: acorn.parse(src, { ...opts, sourceType: 'script' }) };
    } catch (e2) {
      return { error: e1.message };
    }
  }
}

function scanJs(findings, file, text, { base = 0, whole = text } = {}) {
  const report = makeReporter(findings, file, whole, base);
  const { ast, error } = parseJs(text);
  if (!ast) {
    findings.add({ file, rule: 'js-unparsable', severity: 'FAIL', min: 0, note: 'could not parse as ES (syntax newer than acorn, or a broken chunk)', reason: error, snippet: '', line: 0, col: 0, byte: 0 });
    return;
  }
  if (text.startsWith('#!')) report({ id: 'js-hashbang', min: 99, note: 'hashbang in a browser chunk', degrades: true }, 'WARN', 0);

  const guarded = (name) =>
    new RegExp(`typeof\\s+[\\w$.]*\\b${name}\\b|["']${name}["']\\s*in\\b|\\.${name}\\s*\\?\\.\\(|\\?\\.${name}\\b|&&\\s*[\\w$.]*\\.${name}\\b`).test(text);
  const inTry = (node) => {
    for (let p = node.__p; p; p = p.__p) if (p.type === 'TryStatement') return true;
    return false;
  };
  const apiByMember = new Map();
  for (const r of API_RULES) if (r.kind === 'member' && r.min > findings.target) apiByMember.set(r.name, r);
  const apiStatic = API_RULES.filter((r) => r.kind === 'static' && r.min > findings.target);
  const apiGlobal = new Map(API_RULES.filter((r) => r.kind === 'global' && r.min > findings.target).map((r) => [r.name, r]));
  const propRules = new Map(PROP_RULES.filter((r) => r.min > findings.target).map((r) => [r.key, r]));
  const eventRules = new Map(EVENT_RULES.filter((r) => r.min > findings.target).map((r) => [r.event, r]));
  const cssInString = CSS_VALUE_RULES.filter((r) => !r.props && r.min > findings.target && r.id !== 'css-dvh-ok');

  const apiHit = (rule, node, label) => {
    // Library code nearly always tests for the feature first; report that as WARN, the rest as FAIL.
    const g = guarded(rule.name);
    report(rule, g ? 'WARN' : 'FAIL', node.start, { reason: g ? `${label} - feature check for "${rule.name}" exists in this file` : `${label} - no feature check in this file` });
  };

  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    switch (node.type) {
      case 'StaticBlock':
        report({ id: 'class-static-block', ...SYNTAX['class-static-block'] }, 'FAIL', node.start);
        break;
      case 'Literal':
        if (node.regex) {
          if (hasLookbehind(node.regex.pattern)) report({ id: 'regex-lookbehind', ...SYNTAX['regex-lookbehind'] }, 'FAIL', node.start);
          if (node.regex.flags.includes('v')) report({ id: 'regex-v-flag', ...SYNTAX['regex-v-flag'] }, 'FAIL', node.start);
          if (hasModifiers(node.regex.pattern)) report({ id: 'regex-modifiers', ...SYNTAX['regex-modifiers'] }, 'FAIL', node.start);
        } else if (typeof node.value === 'string') {
          stringChecks(node, node.value);
        }
        break;
      case 'TemplateElement':
        stringChecks(node, node.value.cooked ?? node.value.raw);
        break;
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
        if (node.attributes?.length) report({ id: 'import-attributes', ...SYNTAX['import-attributes'] }, 'FAIL', node.start);
        break;
      case 'MemberExpression': {
        const name = !node.computed && node.property.type === 'Identifier' ? node.property.name : null;
        if (name) {
          const r = apiByMember.get(name);
          if (r && !(r.generic && !node.__p)) apiHit(r, node, `.${name}`);
          if (node.object.type === 'Identifier') {
            for (const s of apiStatic) if (s.obj === node.object.name && s.name === name) apiHit(s, node, `${s.obj}.${name}`);
          }
        }
        break;
      }
      case 'Identifier':
        if (apiGlobal.has(node.name) && node.__p && !(node.__p.type === 'MemberExpression' && node.__p.property === node && !node.__p.computed) && !(node.__p.type === 'Property' && node.__p.key === node && !node.__p.computed)) {
          // typeof X guard sits in a UnaryExpression
          const r = apiGlobal.get(node.name);
          if (!(node.__p.type === 'UnaryExpression' && node.__p.operator === 'typeof')) apiHit(r, node, node.name);
        }
        break;
      case 'Property': {
        const k = node.key.type === 'Identifier' ? node.key.name : node.key.type === 'Literal' ? String(node.key.value) : null;
        if (k && propRules.has(k) && !node.computed) {
          const r = propRules.get(k);
          // only DOM props: skip when the whole object is obviously config (cheap heuristic: value is boolean-ish or string)
          report(r, 'WARN', node.start, { reason: r.note });
        }
        break;
      }
      case 'CallExpression':
        if (node.arguments.length && node.arguments[0].type === 'Literal' && typeof node.arguments[0].value === 'string' && eventRules.has(node.arguments[0].value) && node.callee.type === 'MemberExpression' && node.callee.property.name === 'addEventListener') {
          report(eventRules.get(node.arguments[0].value), 'WARN', node.start, { reason: 'event never fires on old Safari' });
        }
        break;
      default:
    }
    for (const key in node) {
      if (key === '__p') continue;
      const v = node[key];
      if (v && typeof v === 'object') {
        if (Array.isArray(v)) {
          for (let i = v.length - 1; i >= 0; i--) if (v[i] && typeof v[i].type === 'string') (v[i].__p = node), stack.push(v[i]);
        } else if (typeof v.type === 'string') (v.__p = node), stack.push(v);
      }
    }
  }

  function stringChecks(node, value) {
    if (value.length < 4) return;
    if (value.includes('(?<') && hasLookbehind(value)) {
      const p = node.__p;
      const direct = p && (p.type === 'NewExpression' || p.type === 'CallExpression') && p.callee.type === 'Identifier' && p.callee.name === 'RegExp';
      report({ id: 'regex-lookbehind-string', ...SYNTAX['regex-lookbehind'] }, direct && !inTry(node) ? 'FAIL' : 'WARN', node.start, { reason: direct ? (inTry(node) ? 'new RegExp inside try (feature probe?)' : 'new RegExp("...") without try') : 'string that looks like a lookbehind' });
    }
    // CSS written in JS strings (inline styles, <style> text): same value rules, but there is no fallback we can see.
    if (!/\[[^\]]*(?:cq|color-mix)/.test(value) && /color-mix\(|cq(?:w|h|i|b|min|max)\b|\bin\s+(?:oklab|oklch)\b/i.test(value)) {
      for (const r of cssInString) {
        if (!r.re.test(value)) continue;
        const sup = /@supports|CSS\.supports/.test(value) || /CSS\.supports/.test(text);
        report({ ...r, id: `js-string-${r.id}` }, sup ? 'WARN' : 'FAIL', node.start, { reason: sup ? '@supports / CSS.supports in the same file' : 'CSS in a JS string with no visible fallback' });
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// HTML (prerendered pages): inline <style> and <script>
// ---------------------------------------------------------------------------------------------------------------
function scanHtml(findings, file, text) {
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) scanCss(findings, file, m[1], { base: m.index + m[0].indexOf(m[1]), whole: text });
  for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc=/.test(m[1]) || /type=["'](?:application\/(?:ld\+)?json|importmap|speculationrules)/i.test(m[1]) || !m[2].trim()) continue;
    scanJs(findings, file, m[2], { base: m.index + m[0].indexOf(m[2]), whole: text });
  }
  for (const m of text.matchAll(/\bstyle="([^"]*)"/gi)) {
    const v = m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    scanCss(findings, file, `x{${v}}`, { base: m.index + m[0].indexOf(m[1]) - 2, whole: text });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Allowlist
// ---------------------------------------------------------------------------------------------------------------
function loadAllowlist(file) {
  if (!existsSync(file)) return [];
  const json = JSON.parse(readFileSync(file, 'utf8'));
  const entries = json.entries ?? [];
  for (const [i, e] of entries.entries()) {
    if (!e.rule || !e.reason || String(e.reason).trim().length < 10) throw new Error(`${file}: entry #${i} needs "rule" and a real "reason"`);
  }
  return entries.map((e) => ({ ...e, used: 0 }));
}
const allowed = (entries, f) => {
  const e = entries.find((x) => x.rule === f.rule && (!x.file || f.file.replaceAll('\\', '/').includes(x.file)) && (!x.match || f.snippet.includes(x.match) || f.reason.includes(x.match)));
  if (e) e.used++;
  return e;
};

// ---------------------------------------------------------------------------------------------------------------
function main() {
  const opts = parseArgs(process.argv.slice(2));
  const target = opts.target ?? targetFromPackageJson();
  let roots = opts.paths;
  if (!roots.length) {
    roots = [path.join(ROOT, '.next', 'static')];
    if (opts.html) roots.push(path.join(ROOT, '.next', 'server', 'app'));
  }
  const existing = roots.filter((r) => existsSync(r));
  if (!existing.length || (!opts.paths.length && !existsSync(roots[0]))) {
    console.error('ios15-compat-check: no build output to scan (.next/static is missing).');
    console.error('Produce one:  NODE_OPTIONS=--max-old-space-size=6144 npx next build   (env as in .github/workflows/ci.yml; see docs/operations/IOS15-COMPAT-CHECK.md)');
    console.error('or scan any directory:  node scripts/ops/ios15-compat-check.mjs <dir>');
    process.exit(2);
  }
  const findings = new Findings(target);
  const files = existing.flatMap((r) => walk(r)).filter((f) => /\.(?:js|mjs|css|html)$/.test(f) && (opts.html || !f.endsWith('.html')));
  const scanned = { js: 0, css: 0, html: 0, bytes: 0 };
  for (const f of files.filter((x) => /\.(?:css|html)$/.test(x))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/@supports\s+not\s*\(([^{]*?)\)\s*\{/g)) findings.probes.add(m[1]);
  }
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    scanned.bytes += text.length;
    const rel = path.relative(ROOT, f).replaceAll('\\', '/');
    const shown = rel.startsWith('..') ? f.replaceAll('\\', '/') : rel;
    if (f.endsWith('.css')) (scanned.css++, scanCss(findings, shown, text));
    else if (f.endsWith('.html')) (scanned.html++, scanHtml(findings, shown, text));
    else {
      // Next's nomodule polyfill bundle never reaches Safari 15 (it supports <script type=module>).
      if (/polyfill-nomodule/.test(f)) continue;
      scanned.js++;
      scanJs(findings, shown, text);
    }
  }

  const allowFile = opts.allowlist ?? path.join(ROOT, 'scripts', 'ops', 'ios15-compat-allowlist.json');
  const allow = loadAllowlist(allowFile);
  const kept = [];
  let allowedCount = 0;
  for (const f of findings.items) {
    if (allowed(allow, f)) allowedCount++;
    else kept.push(f);
  }
  const sev = (f) => (opts.warnAsFail && f.severity === 'WARN' ? 'FAIL' : f.severity);
  const fails = kept.filter((f) => sev(f) === 'FAIL');
  const warns = kept.filter((f) => sev(f) === 'WARN');
  const unused = allow.filter((e) => !e.used);

  if (opts.json) {
    console.log(JSON.stringify({ target, scanned, fails, warns, allowed: allowedCount, unusedAllowlist: unused.map((e) => e.rule) }, null, 2));
  } else {
    console.log(`ios15-compat-check: target Safari/iOS ${target}; scanned ${scanned.js} js, ${scanned.css} css, ${scanned.html} html (${(scanned.bytes / 1e6).toFixed(1)} MB)`);
    const group = (list) => {
      const g = new Map();
      for (const f of list) {
        const k = `${f.rule}|${f.file}`;
        if (!g.has(k)) g.set(k, []);
        g.get(k).push(f);
      }
      return g;
    };
    for (const [title, list] of [['FAIL', fails], ['WARN', warns]]) {
      if (!list.length) continue;
      console.log(`\n== ${title} (${list.length}) ==`);
      for (const items of group(list).values()) {
        const f = items[0];
        console.log(`[${f.rule}] ${f.note} (needs Safari ${f.min >= 99 ? 'n/a' : f.min}) x${items.length}  ${f.file}`);
        for (const it of opts.verbose ? items : items.slice(0, 3)) console.log(`    ${it.line}:${it.col} @byte ${it.byte}  ${it.reason ? `(${it.reason}) ` : ''}${it.snippet}`);
        if (!opts.verbose && items.length > 3) console.log(`    ... ${items.length - 3} more (--verbose)`);
      }
    }
    if (unused.length) console.log(`\nunused allowlist entries (stale?): ${unused.map((e) => e.rule + (e.file ? `@${e.file}` : '')).join(', ')}`);
    console.log(`\nsummary: ${fails.length} FAIL, ${warns.length} WARN, ${allowedCount} allowlisted`);
  }
  process.exit(fails.length ? 1 : 0);
}

main();
