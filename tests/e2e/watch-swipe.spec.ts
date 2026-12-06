import { expect, test, devices, type Page } from "@playwright/test";

/**
 * Horizontal swipe between videos on a phone (docs/architecture/public-shell-and-player.md, "Przesuwanie filmów palcem").
 * Needs a server with at least two videos open to a guest (E2E_BASE_URL or `npm run dev` with a database);
 * without them the scenarios skip. Touch is real touch input sent through the Chrome DevTools protocol.
 */
test.use({ ...devices["Pixel 7"], hasTouch: true });

type Point = { x: number; y: number };

async function swipe(page: Page, from: Point, to: Point, steps = 10) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

const currentSlug = (page: Page) => new URL(page.url()).searchParams.get("v");

async function openHome(page: Page) {
  // The entry gate is skipped the way a returning visitor in the same tab skips it.
  await page.addInitScript(() => window.sessionStorage.setItem("polutek:revealed", "1"));
  await page.goto("/");
  await page.locator("#video-title").waitFor();
  const links = page.locator('[data-testid="mobile-videos-panel"] a[href*="?v="]');
  await page.getByRole("button", { name: /filmy|videos/i }).first().click().catch(() => undefined);
  const count = await links.count();
  test.skip(count < 2, "needs at least two videos open to a guest");
  return count;
}

test.describe("swipe between videos (mobile, touch)", () => {
  test("left and right swipes change ?v= and the loop wraps around", async ({ page }) => {
    const total = await openHome(page);
    const startTitle = await page.locator("#video-title").innerText();
    const mid = { x: 200, y: 420 };

    await swipe(page, { x: 330, y: mid.y }, { x: 60, y: mid.y });
    await expect.poll(() => currentSlug(page)).not.toBeNull();
    await expect(page.locator("#video-title")).not.toHaveText(startTitle);
    const second = currentSlug(page);

    await swipe(page, { x: 60, y: mid.y }, { x: 330, y: mid.y });
    await expect(page.locator("#video-title")).toHaveText(startTitle);
    await expect.poll(() => currentSlug(page)).not.toBe(second);

    // One full lap returns to the first video: the last video is followed by the first.
    for (let i = 0; i < total; i++) await swipe(page, { x: 330, y: mid.y }, { x: 60, y: mid.y });
    await expect(page.locator("#video-title")).toHaveText(startTitle);
  });

  test("vertical scrolling does not change the video", async ({ page }) => {
    await openHome(page);
    const title = await page.locator("#video-title").innerText();
    await swipe(page, { x: 200, y: 600 }, { x: 206, y: 200 });
    await expect(page.locator("#video-title")).toHaveText(title);
  });

  test("a drag on the progress bar does not change the video", async ({ page }) => {
    await openHome(page);
    const bar = page.locator(".mc-scrub").first();
    test.skip((await bar.count()) === 0, "the player is not shown for this video");
    const title = await page.locator("#video-title").innerText();
    const box = (await bar.boundingBox())!;
    const y = box.y + box.height / 2;
    await swipe(page, { x: box.x + box.width * 0.9, y }, { x: box.x + box.width * 0.1, y });
    await expect(page.locator("#video-title")).toHaveText(title);
  });

  test("a touch near the screen edge is left to the system back gesture", async ({ page }) => {
    await openHome(page);
    const title = await page.locator("#video-title").innerText();
    await swipe(page, { x: 6, y: 420 }, { x: 300, y: 420 });
    await expect(page.locator("#video-title")).toHaveText(title);
  });
});
