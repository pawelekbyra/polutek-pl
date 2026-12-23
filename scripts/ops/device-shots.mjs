#!/usr/bin/env node
// Device screenshots (docs/operations/DEVICE-TESTING.md): the same pages on a matrix of emulated devices with Playwright
// WebKit, Chromium and Firefox. Per page and device: an above-the-fold shot and a full-page shot, plus the console errors,
// uncaught page errors and failed requests seen while loading. Prints a summary table, exits 1 on any uncaught page error.
//
//   npm run ops:device-shots -- --paths / /watch/local-hero
//   npm run ops:device-shots -- --base https://www.pawelperfect.com --paths / /regulamin          (public pages of production)
//   npm run ops:device-shots -- --auth premium --paths / /watch/jj                                  (local app, seeded Premium user)
//
// Options: --base URL (default http://localhost:3000)   --paths P1 P2 ... (default /)   --auth premium|user|admin (local only)
//          --engines webkit,chromium,firefox   --devices id1,id2 (see DEVICES)   --out DIR (default .claude/device-shots/<time>)
//          --settle MS (wait after load, default 1500)   --no-sheet (skip the contact sheet)   --no-warmup   --strict (console errors fail too)
//          --keep-gate (do not skip the "Follow the white rabbit" entrance screen)
//
// HONEST LIMIT: Playwright WebKit on Windows is NOT real iOS Safari, and "iPhone 7 / iOS 15" below is a 375x667 viewport with
// an iOS 15 user agent on a modern WebKit. It shows layout and rendering on those sizes; it cannot reproduce the missing
// features of Safari 15 (those are covered by lint rules and unit tests, see the doc) nor real touch, fonts or GPU behaviour.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, devices, firefox, webkit } from "playwright";
import { createStorageState } from "../dev/playwright-login.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const IOS15_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1";

/** id -> { label, engines, context options }. Light colour scheme everywhere. */
export const DEVICES = {
  "iphone-se": { label: "iPhone SE (320x568)", engines: ["webkit"], use: devices["iPhone SE"] },
  "iphone-7-ios15": {
    label: "iPhone 7-like 375x667, iOS 15 UA",
    engines: ["webkit"],
    use: { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IOS15_UA },
  },
  "iphone-15": { label: "iPhone 15", engines: ["webkit"], use: devices["iPhone 15"] },
  ipad: { label: "iPad (gen 7)", engines: ["webkit"], use: devices["iPad (gen 7)"] },
  "pixel-7": { label: "Pixel 7", engines: ["chromium"], use: devices["Pixel 7"] },
  "desktop-1366": { label: "Desktop 1366x768", engines: ["chromium", "firefox", "webkit"], use: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 } },
  "desktop-1920": { label: "Desktop 1920x1080", engines: ["chromium"], use: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 } },
};
const LAUNCHERS = { webkit, chromium, firefox };

function parseArgs(argv) {
  const opts = { base: "http://localhost:3000", paths: [], auth: null, engines: ["webkit", "chromium", "firefox"], devices: Object.keys(DEVICES), out: null, settle: 1500, sheet: true, strict: false, keepGate: false, warmup: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--base") opts.base = next();
    else if (a === "--auth") opts.auth = next();
    else if (a === "--engines") opts.engines = next().split(",");
    else if (a === "--devices") opts.devices = next().split(",");
    else if (a === "--out") opts.out = next();
    else if (a === "--settle") opts.settle = Number(next());
    else if (a === "--no-sheet") opts.sheet = false;
    else if (a === "--strict") opts.strict = true;
    else if (a === "--keep-gate") opts.keepGate = true;
    else if (a === "--no-warmup") opts.warmup = false;
    else if (a === "--paths") {
      while (argv[i + 1] && !argv[i + 1].startsWith("--")) opts.paths.push(argv[++i]);
    } else {
      console.error(`unknown option ${a}`);
      process.exit(2);
    }
  }
  if (opts.paths.length === 0) opts.paths = ["/"];
  const mangled = opts.paths.find((p) => /^[A-Za-z]:[\\/]/.test(p));
  if (mangled) {
    console.error(`path "${mangled}" was rewritten by Git Bash (MSYS path conversion). Run with MSYS_NO_PATHCONV=1, or use PowerShell/cmd.`);
    process.exit(2);
  }
  opts.paths = opts.paths.map((p) => (p.startsWith("/") ? p : `/${p}`));
  for (const d of opts.devices) if (!DEVICES[d]) { console.error(`unknown device "${d}" (known: ${Object.keys(DEVICES).join(", ")})`); process.exit(2); }
  for (const e of opts.engines) if (!LAUNCHERS[e]) { console.error(`unknown engine "${e}"`); process.exit(2); }
  return opts;
}

const slug = (p) => (p === "/" ? "home" : p.replace(/^\/+/, "").replace(/[^a-z0-9]+/gi, "-").replace(/-+$/, "").toLowerCase());
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

/** Requests that are not a defect of the page: cancelled by navigation, or the dev server's own channels. */
function ignorableFailure(url, reason) {
  return /ERR_ABORTED|NS_BINDING_ABORTED|cancelled|Load request cancelled/i.test(reason ?? "") || /\/_next\/webpack-hmr|\/__nextjs|_next\/static\/.*\.hot-update/.test(url);
}

async function capture(page, base, pagePath, settle) {
  const problems = { console: [], pageErrors: [], failed: [], http: [] };
  page.on("console", (m) => { if (m.type() === "error") problems.console.push(m.text().slice(0, 300)); });
  page.on("pageerror", (e) => problems.pageErrors.push(String(e?.message ?? e).slice(0, 300)));
  page.on("requestfailed", (r) => { const reason = r.failure()?.errorText; if (!ignorableFailure(r.url(), reason)) problems.failed.push(`${r.url().slice(0, 140)} (${reason})`); });
  page.on("response", (r) => { if (r.status() >= 400 && !ignorableFailure(r.url(), "")) problems.http.push(`${r.status()} ${r.url().slice(0, 140)}`); });
  const response = await page.goto(new URL(pagePath, base).toString(), { waitUntil: "load", timeout: 120_000 });
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(settle);
  return { problems, status: response?.status() ?? 0 };
}

async function contactSheet(outDir, rows, pagePath, browser) {
  const items = rows.filter((r) => r.path === pagePath && r.fold).map((r) => `<figure><img src="${pathToFileURL(r.fold)}"><figcaption>${r.label}<br>${r.engine}</figcaption></figure>`);
  if (items.length === 0) return null;
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:24px;background:#e9ecf3;font:14px/1.3 system-ui,sans-serif;color:#1b1f2a}
    h1{font-size:20px;margin:0 0 16px}.grid{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start}
    figure{margin:0;background:#fff;border:1px solid #cfd5e3;border-radius:10px;padding:10px}
    img{display:block;height:560px;width:auto;max-width:900px;object-fit:contain;border:1px solid #dde1ec}
    figcaption{margin-top:6px;font-weight:600}</style><h1>${pagePath} on ${rows.length ? new Set(rows.map((r) => r.label)).size : 0} devices</h1><div class="grid">${items.join("")}</div>`;
  const htmlFile = path.join(outDir, `sheet-${slug(pagePath)}.html`);
  writeFileSync(htmlFile, html);
  const ctx = await browser.newContext({ viewport: { width: 2400, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(htmlFile).toString());
  await page.waitForLoadState("load");
  const png = path.join(outDir, `contact-sheet-${slug(pagePath)}.png`);
  await page.screenshot({ path: png, fullPage: true });
  await ctx.close();
  return png;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const base = new URL(opts.base).toString();
  const outDir = path.resolve(root, opts.out ?? path.join(".claude", "device-shots", stamp()));
  mkdirSync(outDir, { recursive: true });

  let storageState;
  if (opts.auth) {
    storageState = await createStorageState({ role: opts.auth, base }); // refuses non-loopback bases
    console.log(`signed in as the seeded "${opts.auth}" test account (storage state in .local-dev/)`);
  }

  // A cold `next dev` compiles each route on first request, which makes the first loads time out or lose chunks. Warm every
  // path (with the same session) before the browsers start; a production server does not need it.
  if (opts.warmup) {
    const cookie = storageState ? await import("node:fs").then((m) => JSON.parse(m.readFileSync(storageState, "utf8")).cookies.map((c) => `${c.name}=${c.value}`).join("; ")) : "";
    for (const p of opts.paths) {
      await fetch(new URL(p, base), { headers: cookie ? { cookie } : {}, redirect: "follow", signal: AbortSignal.timeout(240_000) }).catch(() => {});
    }
  }

  const rows = [];
  const missing = [];
  for (const engine of opts.engines) {
    const wanted = opts.devices.filter((d) => DEVICES[d].engines.includes(engine));
    if (wanted.length === 0) continue;
    let browser;
    try {
      browser = await LAUNCHERS[engine].launch();
    } catch (error) {
      missing.push(engine);
      console.error(`! ${engine} could not start (${String(error.message).split("\n")[0]}). Install: npm run ops:device-shots:install`);
      continue;
    }
    for (const id of wanted) {
      const device = DEVICES[id];
      const context = await browser.newContext({ ...device.use, colorScheme: "light", locale: "pl-PL", storageState });
      // The entrance gate (sessionStorage "polutek:revealed") is skipped, and the Next dev badge is hidden, unless asked otherwise.
      await context.addInitScript(({ skipGate }) => {
        if (skipGate) { try { sessionStorage.setItem("polutek:revealed", "1"); } catch {} }
        const hide = () => { const st = document.createElement("style"); st.textContent = "nextjs-portal{display:none!important}"; (document.head || document.documentElement).appendChild(st); };
        if (document.head) hide(); else document.addEventListener("DOMContentLoaded", hide);
      }, { skipGate: !opts.keepGate });
      for (const pagePath of opts.paths) {
        const page = await context.newPage();
        const row = { id, label: device.label, engine, path: pagePath, status: 0, fold: null, full: null, error: null, problems: { console: [], pageErrors: [], failed: [], http: [] } };
        try {
          const { problems, status } = await capture(page, base, pagePath, opts.settle);
          row.problems = problems;
          row.status = status;
          const dir = path.join(outDir, slug(pagePath));
          mkdirSync(dir, { recursive: true });
          row.fold = path.join(dir, `${id}-${engine}-fold.png`);
          row.full = path.join(dir, `${id}-${engine}-full.png`);
          await page.screenshot({ path: row.fold });
          await page.screenshot({ path: row.full, fullPage: true });
        } catch (error) {
          row.error = String(error.message).split("\n")[0];
        }
        await page.close();
        rows.push(row);
      }
      await context.close();
    }
    await browser.close();
  }

  const sheets = [];
  if (opts.sheet && rows.length > 0) {
    const sheetBrowser = await chromium.launch().catch(() => null);
    if (sheetBrowser) {
      for (const p of opts.paths) {
        const sheet = await contactSheet(outDir, rows, p, sheetBrowser);
        if (sheet) sheets.push(sheet);
      }
      await sheetBrowser.close();
    }
  }

  // Summary
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`\n${pad("device", 34)}${pad("engine", 10)}${pad("path", 22)}${pad("HTTP", 6)}${pad("pageErr", 9)}${pad("console", 9)}${pad("failedReq", 10)}result`);
  let pageErrors = 0;
  let consoleErrors = 0;
  for (const r of rows) {
    const pe = r.problems.pageErrors.length;
    const ce = r.problems.console.length;
    const fr = r.problems.failed.length + r.problems.http.length;
    pageErrors += pe + (r.error ? 1 : 0);
    consoleErrors += ce;
    const result = r.error ? `ERROR ${r.error}` : pe ? "PAGE ERROR" : ce || fr ? "warnings" : "ok";
    console.log(`${pad(r.label, 34)}${pad(r.engine, 10)}${pad(r.path, 22)}${pad(r.status, 6)}${pad(pe, 9)}${pad(ce, 9)}${pad(fr, 10)}${result}`);
  }
  const details = rows.filter((r) => r.problems.pageErrors.length || r.problems.console.length || r.problems.failed.length || r.problems.http.length);
  if (details.length) {
    console.log("\nDetails (first lines per device):");
    for (const r of details) {
      const lines = [...r.problems.pageErrors.map((m) => `pageerror: ${m}`), ...r.problems.console.slice(0, 3).map((m) => `console: ${m}`), ...[...r.problems.http, ...r.problems.failed].slice(0, 3).map((m) => `request: ${m}`)];
      console.log(`- ${r.label} / ${r.engine} ${r.path}\n    ${lines.join("\n    ")}`);
    }
  }
  writeFileSync(path.join(outDir, "summary.json"), JSON.stringify({ base, auth: opts.auth, generatedAt: new Date().toISOString(), rows }, null, 2));
  console.log(`\nScreenshots: ${path.relative(root, outDir)}${sheets.length ? `\nContact sheet: ${sheets.map((s) => path.relative(root, s)).join(", ")}` : ""}`);
  if (missing.length) console.log(`Engines not run: ${missing.join(", ")}`);

  if (pageErrors > 0 || (opts.strict && consoleErrors > 0)) {
    console.error(`FAILED: ${pageErrors} uncaught page error(s)${opts.strict ? `, ${consoleErrors} console error(s)` : ""}`);
    process.exit(1);
  }
  if (rows.length === 0) {
    console.error("FAILED: nothing was captured (no engine available?)");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
