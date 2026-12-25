// Device matrix smoke journey (roadmap R5): home, watch page with the playlist, the tip gate for the seeded Premium user (and its
// absence for everybody else), the sign-in window and the Premium pass checkout up to the payment-method step.
// Runs on every project of playwright.device.config.ts. Web-first assertions only: no fixed sleeps.
import { WATCH_PATH, PREMIUM_OFFER_PATH, authFile } from "./support/env";
import { expect, expectClean, expectNoHorizontalOverflow, clickUntilVisible, openPlaylist, test } from "./support/fixtures";

const ANONYMOUS = { cookies: [], origins: [] };
// The tip gate (and the playlist) exist twice in the DOM: one copy for the mobile layout, one for the desktop layout.
const tipGate = (page: import("@playwright/test").Page) => page.locator('[data-testid="sidebar-tip-gate"]:visible');

test.describe("anonymous visitor", () => {
  test.use({ storageState: ANONYMOUS });

  test("home loads without page errors and shows the playlist", async ({ page, problems }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await openPlaylist(page);
    await expect(page.locator('[data-testid="sidebar-premium-section"]:visible').first()).toBeVisible();
    await expect(page.locator('a[href*="?v="]:visible, a[href*="/watch/"]:visible').first()).toBeVisible();
    await expect(tipGate(page)).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "home");
    expectClean(problems);
  });

  test("watch page opens the seeded video", async ({ page, problems }) => {
    const response = await page.goto(WATCH_PATH);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: /Local hero video/ })).toBeVisible();
    await openPlaylist(page);
    await expect(page.locator('[data-testid="sidebar-premium-section"]:visible').first()).toBeVisible();
    await expect(tipGate(page)).toHaveCount(0);
    expectClean(problems);
  });

  test("sign-in window opens with e-mail and password fields", async ({ page, problems }) => {
    await page.goto("/");
    const dialog = page.getByRole("dialog");
    await clickUntilVisible(page.getByRole("button", { name: /^(wejście|enter|zaloguj się|sign in)$/i }).first(), dialog);
    await expect(dialog.locator('input[type="email"]')).toBeVisible();
    await expect(dialog.locator('input[type="password"]')).toBeVisible();
    await expectNoHorizontalOverflow(page, "sign-in window");
    expectClean(problems);
  });
});

test.describe("signed-in user without Premium", () => {
  test.use({ storageState: authFile("user") });

  test("watch page has no tip gate", async ({ page, problems }) => {
    await page.goto(WATCH_PATH);
    await expect(page.getByRole("heading", { level: 1, name: /Local hero video/ })).toBeVisible();
    await openPlaylist(page);
    await expect(page.locator('[data-testid="sidebar-premium-section"]:visible').first()).toBeVisible();
    await expect(tipGate(page)).toHaveCount(0);
    expectClean(problems);
  });
});

test.describe("seeded Premium user", () => {
  test.use({ storageState: authFile("premium") });

  test("watch page shows the tip gate under the playlist and a click with tips off only shows a note", async ({ page, problems }) => {
    await page.goto(WATCH_PATH);
    await expect(page.getByRole("heading", { level: 1, name: /Local hero video/ })).toBeVisible();
    await openPlaylist(page, tipGate(page));
    const gate = tipGate(page);
    await expect(gate).toHaveCount(1);
    await expect(gate).toBeVisible();
    await expect(gate.getByTestId("sidebar-tip-amount")).toHaveValue("10");
    await expect(gate.getByTestId("sidebar-tip-submit")).toBeVisible();
    await expectNoHorizontalOverflow(page, "watch with tip gate");

    // Tips are off on the local server: a click shows a calm note and starts no checkout.
    await clickUntilVisible(gate.getByTestId("sidebar-tip-submit"), page.getByTestId("sidebar-tip-soon").and(page.locator(":visible")));
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expectClean(problems);
  });

  test("Premium pass checkout steps from the plan to the payment-method step", async ({ page, problems }) => {
    await page.goto(PREMIUM_OFFER_PATH);
    const dialog = page.getByRole("dialog");
    await clickUntilVisible(page.getByRole("button", { name: /Kup Premium|Get Premium/ }).first(), dialog);
    await expect(dialog.getByRole("status").filter({ hasText: /1 z 3|1 of 3/ })).toBeAttached();
    await expectFitsViewport(page, "checkout step 1");

    const stepTwo = dialog.getByRole("status").filter({ hasText: /2 z 3|2 of 3/ });
    await expect(async () => {
      if ((await stepTwo.count()) === 0) await dialog.getByRole("button", { name: /^(Dalej|Next)/ }).click({ timeout: 25_000 });
      await expect(stepTwo).toBeAttached({ timeout: 3_000 });
    }).toPass({ timeout: 90_000 });
    await expect(dialog.getByRole("button", { name: /Wstecz|Back/ })).toBeVisible();
    await expectFitsViewport(page, "checkout step 2 (payment method)");
    await expectNoHorizontalOverflow(page, "checkout step 2");
    expectClean(problems);
  });
});

/** Dialog content must stay inside the viewport horizontally (no clipped buttons) and must not scroll sideways itself. */
async function expectFitsViewport(page: import("@playwright/test").Page, what: string): Promise<void> {
  const result = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return { missing: true, spill: [] as string[], scroll: 0, client: 0 };
    const vw = document.documentElement.clientWidth;
    const spill: string[] = [];
    for (const el of dialog.querySelectorAll("button, a, input, select")) {
      const rect = (el as HTMLElement).getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.left < -1 || rect.right > vw + 1) spill.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30)}" ${Math.round(rect.left)}..${Math.round(rect.right)} of ${vw}`);
    }
    const d = dialog as HTMLElement;
    return { missing: false, spill, scroll: d.scrollWidth, client: d.clientWidth };
  });
  expect.soft(result.missing, `${what}: dialog present`).toBe(false);
  expect.soft(result.spill, `${what}: controls outside the viewport`).toEqual([]);
  expect.soft(result.scroll, `${what}: dialog scrollWidth vs clientWidth`).toBeLessThanOrEqual(result.client + 1);
}
