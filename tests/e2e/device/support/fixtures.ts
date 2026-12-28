// Shared fixtures of the device matrix smoke: the entrance gate is skipped, the Next dev badge hidden, and every page error and
// unexpected console error of a test is collected so a test can assert there were none (`expectClean`).
import { expect, test as base, type Locator, type Page } from "@playwright/test";

/** Console errors that are known artefacts of the LOCAL seed or of `next dev`, not defects of the page (docs/operations/DEVICE-TESTING.md). */
const IGNORED_CONSOLE = [
  // Seeded thumbnails point at /wuthering.jpg through a 307; the dev image optimiser answers 500 for it (matched by the
  // address of the request, so a 500 of a page or an API route still fails the test).
  /\/_next\/image/i,
  // Dev-only React warning, documented as a warning and not a page error.
  /state update on a component that hasn't mounted yet/i,
  // Seeded videos have no media (no HLS / R2): the player cannot load a source.
  /\.m3u8|\/api\/videos\/[^/]+\/(stream|hls)/i,
  // Dev server channels.
  /webpack-hmr|__nextjs|hot-update/i,
];

/**
 * Page errors that only `next dev` produces: React's server-component profiling calls performance.measure with a server
 * timestamp that can precede the browser's time origin ("cannot have a negative time stamp"). It is absent from production builds.
 */
const IGNORED_PAGE_ERRORS = [/cannot have a negative time stamp/i];

export interface Problems {
  pageErrors: string[];
  consoleErrors: string[];
}

export const test = base.extend<{ problems: Problems }>({
  problems: [
    async ({ page }, provide) => {
      const problems: Problems = { pageErrors: [], consoleErrors: [] };
      page.on("pageerror", (error) => {
        const text = String(error?.message ?? error);
        if (!IGNORED_PAGE_ERRORS.some((pattern) => pattern.test(text))) problems.pageErrors.push(text.slice(0, 300));
      });
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const text = message.text();
        if (IGNORED_CONSOLE.some((pattern) => pattern.test(text) || pattern.test(message.location().url))) return;
        problems.consoleErrors.push(text.slice(0, 300));
      });
      await provide(problems);
    },
    { auto: true },
  ],
  context: async ({ context }, provide) => {
    // The entrance screen ("Follow the white rabbit") is skipped by this sessionStorage flag; the dev badge would overlap UI.
    await context.addInitScript(() => {
      try {
        sessionStorage.setItem("polutek:revealed", "1");
      } catch {
        // storage unavailable: the gate simply shows
      }
      const hide = () => {
        const style = document.createElement("style");
        style.textContent = "nextjs-portal{display:none!important}";
        (document.head || document.documentElement).appendChild(style);
      };
      if (document.head) hide();
      else document.addEventListener("DOMContentLoaded", hide);
    });
    await provide(context);
  },
});

export { expect };

/** Fails when the test saw an uncaught page error or an unexpected console error. */
export function expectClean(problems: Problems): void {
  expect.soft(problems.pageErrors, "uncaught page errors").toEqual([]);
  expect.soft(problems.consoleErrors, "unexpected console errors").toEqual([]);
}

/** The document itself must not scroll sideways (a wider inner element is fine when it is clipped or scrolls on its own). */
export async function expectNoHorizontalOverflow(page: Page, what: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const el = document.documentElement;
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, bodyScrollWidth: document.body.scrollWidth };
  });
  expect.soft(metrics.scrollWidth, `${what}: documentElement.scrollWidth vs clientWidth ${metrics.clientWidth}`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect.soft(metrics.bodyScrollWidth, `${what}: body.scrollWidth vs clientWidth ${metrics.clientWidth}`).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

/**
 * Below the `lg` breakpoint the playlist and the tip gate live in the "Videos" tab (default tab: comments); on desktop they are
 * in the sidebar. Opens the tab when the tab bar is shown, so the same assertions work on every device. The click is retried
 * until `target` is visible: a click that lands before hydration, or a late state reset of the page, must not make the test flaky.
 */
export async function openPlaylist(page: Page, target?: Locator): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const tabs = page.locator("#watch-tabs");
  const visibleTarget = target ?? page.locator('[data-testid="sidebar-premium-section"]:visible').first();
  await expect(async () => {
    if (await tabs.isVisible()) {
      const videosTab = tabs.getByRole("button").nth(1);
      if ((await videosTab.getAttribute("aria-pressed")) !== "true") await videosTab.click();
    }
    await expect(visibleTarget).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
}

/**
 * Clicks `trigger` until `outcome` is visible. A click that lands before React has hydrated the page does nothing (Playwright
 * does not wait for hydration), which on a slow device or a cold dev server is the main source of flakiness: retry instead of sleeping.
 */
export async function clickUntilVisible(trigger: Locator, outcome: Locator): Promise<void> {
  await expect(async () => {
    if (!(await outcome.isVisible())) await trigger.click({ timeout: 25_000 });
    await expect(outcome).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000 });
}
