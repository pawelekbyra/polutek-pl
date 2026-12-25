// No document-level horizontal scroll at the narrowest widths we support (320 px = iPhone SE class, 375 px = iPhone 7 class),
// on the pages a visitor lands on. Run on every project: the check is about layout, so the engine matters.
import { PREMIUM_OFFER_PATH, WATCH_PATH, authFile } from "./support/env";
import { expect, expectNoHorizontalOverflow, openPlaylist, test } from "./support/fixtures";

const WIDTHS = [320, 375] as const;
const PAGES = [
  { name: "home", path: "/", heading: undefined },
  { name: "watch", path: WATCH_PATH, heading: /Local hero video/ },
  { name: "premium offer", path: PREMIUM_OFFER_PATH, heading: /Premium/ },
] as const;

test.describe("anonymous", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  for (const width of WIDTHS) {
    for (const entry of PAGES) {
      test(`${entry.name} at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(entry.path);
        await expect(page.getByRole("heading", { level: 1, ...(entry.heading ? { name: entry.heading } : {}) }).first()).toBeVisible();
        await expectNoHorizontalOverflow(page, `${entry.name} @${width}`);
      });
    }
  }
});

test.describe("Premium user (tip gate present)", () => {
  test.use({ storageState: authFile("premium") });
  for (const width of WIDTHS) {
    test(`watch with tip gate at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(WATCH_PATH);
      await openPlaylist(page, page.locator('[data-testid="sidebar-tip-gate"]:visible'));
      await expect(page.locator('[data-testid="sidebar-tip-gate"]:visible')).toBeVisible();
      await expectNoHorizontalOverflow(page, `watch+tip gate @${width}`);
    });
  }
});
