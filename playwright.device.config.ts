// Device matrix smoke (roadmap R5, docs/operations/DEVICE-SUPPORT-POLICY.md section 5; how to run: docs/operations/DEVICE-TESTING.md).
// Local only, NOT part of `npm test` and not of CI yet (the CI job is R6). It needs the local seeded app:
//   terminal 1: npm run dev:local-premium        (own Postgres, seeded users, fake Stripe keys, no mail)
//   terminal 2: npm run test:e2e:device
// The app must already run: this config never starts a server and never talks to anything but a loopback host
// (the seeded test accounts exist only there). E2E_DEVICE_BASE_URL overrides the address (loopback only).
import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_DEVICE_BASE_URL || "http://localhost:3000";

// Same iOS 15 user agent as scripts/ops/device-shots.mjs: modern WebKit at a 375x667 viewport, NOT real iOS 15 Safari.
const IOS15_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1";

export default defineConfig({
  testDir: "./tests/e2e/device",
  globalSetup: "./tests/e2e/device/support/global-setup.ts",
  // A cold `next dev` compiles a route on first request, so budgets are generous; the warm-up keeps real runs fast.
  timeout: 120_000,
  expect: { timeout: 45_000 },
  fullyParallel: true,
  workers: process.env.E2E_DEVICE_WORKERS ? Number(process.env.E2E_DEVICE_WORKERS) : 2,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./.local-dev/e2e-device-results",
  use: {
    baseURL,
    locale: "pl-PL",
    colorScheme: "light",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-iphone-13", use: { ...devices["iPhone 13"] } },
    {
      name: "webkit-iphone-7-ios15",
      use: {
        browserName: "webkit",
        viewport: { width: 375, height: 667 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        userAgent: IOS15_UA,
      },
    },
    { name: "chromium-pixel-7", use: { ...devices["Pixel 7"] } },
    // Opt-in (E2E_DEVICE_FIREFOX=1): Firefox does not start on every machine (on the Windows admin dev box it fails to spawn).
    ...(process.env.E2E_DEVICE_FIREFOX === "1" ? [{ name: "firefox-desktop", use: { ...devices["Desktop Firefox"] } }] : []),
  ],
});
