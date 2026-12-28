#!/usr/bin/env node
// Narrow-screen overflow scanner (docs/operations/DEVICE-TESTING.md): loads pages of a LOCAL app at phone widths in WebKit and
// Chromium, in every language (address prefix), signed out / as the seeded Premium user / as the seeded admin, and reports
//   - page:   the document is wider than the viewport (horizontal scroll),
//   - bleed:  a visible element sticks out of the viewport and no ancestor clips it,
//   - clip:   text is cut off inside its box (button, link, label with overflow hidden or a text wider than its box),
//   - small:  a control narrower than its text needs (nowrap text wider than the box).
// It also opens the interactive things it finds (menus, dialogs, the Premium offer, the tip gate) and scans them again.
//
//   npm run dev:local-premium                                   (in another terminal)
//   node scripts/ops/overflow-scan.mjs                          (full matrix: 5 widths x 2 engines x 8 languages x 3 sessions)
//   node scripts/ops/overflow-scan.mjs --widths 320,375 --langs pl,de --auth none --engines chromium --paths / /watch/jj
//   node scripts/ops/overflow-scan.mjs --shots                  (small JPEG of every failing case into --out, default .claude/overflow-scan/<time>)
//
// Options: --base URL (loopback only)  --widths  --engines  --langs  --auth none,premium,admin  --paths  --no-probe (skip clicking)
//          --out DIR  --json FILE (write all findings)  --max-probes N (per page, default 6)
// Exit code 1 when anything is found. The result is counted per finding "kind|selector|text" so before/after runs compare.
//
// HONEST LIMIT: Playwright WebKit on Windows is not real iOS Safari (see device-shots.mjs); it shows layout, not Safari 15 gaps.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { createStorageState } from "../dev/playwright-login.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LAUNCHERS = { webkit, chromium };
const ALL_LANGS = ["pl", "en", "de", "es", "fr", "it", "pt", "zh"];
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const DEFAULT_PATHS = ["/", "/watch/local-hero", "/watch/jj", "/watch/local-members", "/channel/polutek", "/search?q=a", "/regulamin", "/polityka-prywatnosci"];

function parseArgs(argv) {
  const o = { base: "http://localhost:3000", widths: [280, 320, 360, 375, 390], engines: ["webkit", "chromium"], langs: ALL_LANGS, auth: ["none", "premium", "admin"], paths: [], probe: true, shots: false, out: null, json: null, maxProbes: 6, settle: 600 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--base") o.base = next();
    else if (a === "--widths") o.widths = next().split(",").map(Number);
    else if (a === "--engines") o.engines = next().split(",");
    else if (a === "--langs") o.langs = next().split(",");
    else if (a === "--auth") o.auth = next().split(",");
    else if (a === "--out") o.out = next();
    else if (a === "--json") o.json = next();
    else if (a === "--max-probes") o.maxProbes = Number(next());
    else if (a === "--settle") o.settle = Number(next());
    else if (a === "--no-probe") o.probe = false;
    else if (a === "--shots") o.shots = true;
    else if (a === "--paths") while (argv[i + 1] && !argv[i + 1].startsWith("--")) o.paths.push(argv[++i]);
    else { console.error(`unknown option ${a}`); process.exit(2); }
  }
  if (o.paths.length === 0) o.paths = DEFAULT_PATHS;
  if (o.paths.some((p) => /^[A-Za-z]:[\\/]/.test(p))) { console.error("a path was rewritten by Git Bash; run with MSYS_NO_PATHCONV=1"); process.exit(2); }
  o.paths = o.paths.map((p) => (p.startsWith("/") ? p : `/${p}`));
  if (!LOOPBACK.has(new URL(o.base).hostname)) { console.error("the scanner signs in seeded accounts: loopback base only"); process.exit(2); }
  for (const e of o.engines) if (!LAUNCHERS[e]) { console.error(`unknown engine ${e}`); process.exit(2); }
  return o;
}

/** Runs inside the page. Returns findings for what is currently on screen. */
function inPageScan() {
  const vw = document.documentElement.clientWidth;
  const out = [];
  const seen = new Set();
  const sel = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 3; n = n.parentElement) {
      let s = n.tagName.toLowerCase();
      const cls = typeof n.className === "string" ? n.className.split(/\s+/).filter(Boolean)[0] : "";
      if (n.id) { parts.unshift(`${s}#${n.id}`); break; }
      if (cls) s += "." + cls.replace(/__[a-zA-Z0-9_-]+$/, "").slice(0, 40);
      parts.unshift(s);
    }
    return parts.join(" > ");
  };
  const text = (el) => (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const add = (kind, el, extra) => {
    const key = `${kind}|${sel(el)}|${text(el)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ kind, selector: sel(el), text: text(el), ...extra });
  };
  if (document.documentElement.scrollWidth > vw + 1) add("page", document.documentElement, { by: document.documentElement.scrollWidth - vw });
  const visible = (el, cs, r) => cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0" && r.width > 0 && r.height > 0;
  // The nearest ancestor that clips (overflow hidden/clip) on x; "scroll" ancestors are deliberate scrollers and are fine.
  const clipper = (el) => {
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (/(auto|scroll)/.test(ox)) return { scroller: true };
      if (/(hidden|clip)/.test(ox)) return { el: p, rect: p.getBoundingClientRect() };
    }
    return null;
  };
  const srOnly = (el, r) => r.width <= 2 || r.height <= 2 || /rect\(0/.test(getComputedStyle(el).clip) || /inset\(50%\)/.test(getComputedStyle(el).clipPath);
  for (const el of document.body.querySelectorAll("*")) {
    if (["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "PATH", "VIDEO", "IMG", "PICTURE", "SOURCE", "CANVAS"].includes(el.tagName.toUpperCase())) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (!visible(el, cs, r) || srOnly(el, r)) continue;
    if (el.closest("[aria-hidden='true'], [inert], .sr-only") && !el.closest("dialog, [role=dialog]")) continue;
    const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    const interactive = el.matches("button, a, label, [role=button], [role=tab], [role=menuitem], input, select, summary");
    if (!hasText && !interactive) continue;
    const c = clipper(el);
    if (c?.scroller) continue;
    if (r.right > vw + 1.5 || r.left < -1.5) {
      // Sticks out of the viewport: if a clipping ancestor hides it, the text is cut; otherwise the page scrolls sideways.
      add(c ? "clip" : "bleed", el, { by: Math.round(Math.max(r.right - vw, -r.left)) });
      continue;
    }
    if (c && (r.right > c.rect.right + 1.5 || r.left < c.rect.left - 1.5)) { add("clip", el, { by: Math.round(Math.max(r.right - c.rect.right, c.rect.left - r.left)) }); continue; }
    // Containers with a role (a clickable scene with a decorative bleeding image) are not text boxes: only real text carriers count.
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && (hasText || el.matches("button, a, label, summary, input, select"))) {
      const ox = cs.overflowX;
      if (/(hidden|clip)/.test(ox) && cs.textOverflow !== "ellipsis") add("clip", el, { by: el.scrollWidth - el.clientWidth });
      else if (ox === "visible" && interactive && cs.whiteSpace.startsWith("nowrap")) add("small", el, { by: el.scrollWidth - el.clientWidth });
    }
    if (el.matches("button, a, label, summary, input, select") && /(hidden|clip)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 0) add("clip", el, { by: el.scrollHeight - el.clientHeight, axis: "y" });
  }
  return out;
}

const slug = (s) => s.replace(/^\/+/, "").replace(/[^a-z0-9]+/gi, "-").replace(/-+$/, "").toLowerCase() || "home";

async function waitSettled(page, settle) {
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(settle);
}

/** Candidates to click: menus, dialog openers, expandable controls, plus the Premium and tip buttons. */
const PROBE_SELECTOR = "button[aria-haspopup], button[aria-expanded='false'], summary, [data-testid*='premium' i], [data-testid*='tip' i], [data-testid*='menu' i], button:has-text('Premium'), button:has-text('Wesprzyj'), button:has-text('Support')";

async function scanCase(ctx, o, c, outDir, results, counters) {
  const page = await ctx.newPage();
  const url = new URL(`${c.lang === "pl" ? "" : `/${c.lang}`}${c.path === "/" && c.lang !== "pl" ? "" : c.path}`, o.base).toString();
  try {
    // Skip the "Follow the white rabbit" entrance screen and hide the Next dev badge (neither is a defect of the page).
    await page.addInitScript(() => {
      try { sessionStorage.setItem("polutek:revealed", "1"); } catch {}
      const hide = () => { const st = document.createElement("style"); st.textContent = "nextjs-portal{display:none!important}"; (document.head || document.documentElement).appendChild(st); };
      if (document.head) hide(); else document.addEventListener("DOMContentLoaded", hide);
    });
    await page.goto(url, { waitUntil: "load", timeout: 90_000 });
    await waitSettled(page, o.settle);
    const record = async (state, found) => {
      counters.states++;
      if (found.length === 0) return;
      for (const f of found) results.push({ ...c, state, ...f });
      if (o.shots) {
        const file = path.join(outDir, `${c.engine}-${c.width}-${c.lang}-${c.auth}-${slug(c.path)}-${slug(state)}.jpg`);
        await page.screenshot({ path: file, type: "jpeg", quality: 40, fullPage: false }).catch(() => {});
      }
    };
    await record("load", await page.evaluate(inPageScan));
    if (o.probe) {
      const handles = await page.locator(PROBE_SELECTOR).elementHandles();
      // Click the element handles themselves: a label cannot find an icon-only button (aria-label is not its text).
      const probes = new Map();
      for (const h of handles) {
        if (probes.size >= o.maxProbes) break;
        const lab = await h.evaluate((el) => (el.getAttribute("aria-label") || el.textContent || el.tagName).replace(/\s+/g, " ").trim().slice(0, 40) + "|" + el.tagName).catch(() => null);
        const vis = await h.isVisible().catch(() => false);
        if (!lab || !vis) continue;
        const [name, tag] = lab.split("|");
        // Nameless elements (label = tag name) are all probed; named ones once.
        probes.set(name === tag ? `${tag} #${probes.size + 1}` : lab, h);
      }
      for (const [lab, h] of probes) {
        const [name] = lab.split("|");
        try {
          if (!(await h.isVisible().catch(() => false))) continue;
          await h.click({ timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(500);
          await record(`after click "${name}"`, await page.evaluate(inPageScan));
          await page.keyboard.press("Escape").catch(() => {});
        } catch { /* a probe that cannot be clicked is not a finding */ }
      }
    }
  } catch (error) {
    results.push({ ...c, state: "load", kind: "error", selector: "", text: String(error?.message ?? error).slice(0, 120) });
  } finally {
    await page.close().catch(() => {});
  }
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(root, o.out ?? path.join(".claude", "overflow-scan", new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)));
  if (o.shots) mkdirSync(outDir, { recursive: true });
  const states = {};
  for (const a of o.auth) if (a !== "none") states[a] = await createStorageState({ role: a, base: o.base });

  // A cold `next dev` compiles every route on first request: warm all paths and languages first.
  for (const a of o.auth) {
    const cookie = a === "none" ? "" : JSON.parse((await import("node:fs")).readFileSync(states[a], "utf8")).cookies.map((x) => `${x.name}=${x.value}`).join("; ");
    for (const lang of o.langs) for (const p of o.paths) {
      const u = new URL(`${lang === "pl" ? "" : `/${lang}`}${p === "/" && lang !== "pl" ? "" : p}`, o.base);
      await fetch(u, { headers: cookie ? { cookie } : {}, redirect: "follow", signal: AbortSignal.timeout(240_000) }).catch(() => {});
    }
    if (a === "none") continue;
  }

  const results = [];
  const counters = { cases: 0, states: 0 };
  for (const engine of o.engines) {
    const browser = await LAUNCHERS[engine].launch();
    try {
      for (const auth of o.auth) for (const width of o.widths) {
        const ctx = await browser.newContext({
          viewport: { width, height: 700 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
          ...(auth !== "none" ? { storageState: states[auth] } : {}),
        });
        for (const lang of o.langs) for (const p of o.paths) {
          counters.cases++;
          await scanCase(ctx, o, { engine, width, lang, auth, path: p }, outDir, results, counters);
        }
        await ctx.close();
      }
    } finally {
      await browser.close();
    }
  }

  // Group identical findings (same kind, selector, text) so the report is a list of defects, not of pages.
  const groups = new Map();
  for (const r of results) {
    const key = `${r.kind}|${r.selector}|${r.text}`;
    const g = groups.get(key) ?? { kind: r.kind, selector: r.selector, text: r.text, count: 0, maxBy: 0, widths: new Set(), langs: new Set(), engines: new Set(), auth: new Set(), where: new Set() };
    g.count++; g.maxBy = Math.max(g.maxBy, r.by ?? 0);
    g.widths.add(r.width); g.langs.add(r.lang); g.engines.add(r.engine); g.auth.add(r.auth); g.where.add(`${r.path} [${r.state}]`);
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => b.count - a.count);
  console.log(`\n${counters.cases} cases, ${counters.states} states scanned, ${results.length} findings in ${list.length} distinct defects\n`);
  for (const g of list) {
    console.log(`${g.kind.padEnd(6)} x${String(g.count).padEnd(4)} by up to ${String(g.maxBy).padEnd(4)}px  ${g.selector}  "${g.text}"`);
    console.log(`        widths ${[...g.widths].sort((a, b) => a - b).join("/")}  langs ${[...g.langs].join(",")}  ${[...g.engines].join(",")}  ${[...g.auth].join(",")}  e.g. ${[...g.where].slice(0, 2).join(" ; ")}`);
  }
  if (o.json) writeFileSync(path.resolve(root, o.json), JSON.stringify({ cases: counters.cases, defects: list.map((g) => ({ ...g, widths: [...g.widths], langs: [...g.langs], engines: [...g.engines], auth: [...g.auth], where: [...g.where] })) }, null, 1));
  if (o.shots) console.log(`\nscreenshots (small JPEG): ${outDir}`);
  process.exit(list.length ? 1 : 0);
}

main().catch((error) => { console.error(error); process.exit(2); });
