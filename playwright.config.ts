import { defineConfig, devices } from "@playwright/test";

const baseURL =
  process.env.E2E_BASE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  "http://127.0.0.1:3000";
const reuseExistingServer =
  !!process.env.E2E_BASE_URL || process.env.PLAYWRIGHT_REUSE_SERVER === "true";
const webServerCommand = process.env.E2E_WEB_SERVER_COMMAND || "npm run dev";

export default defineConfig({
  testDir: "./tests/e2e",
  // The device matrix has its own config (playwright.device.config.ts, npm run test:e2e:device): it needs the local seeded app.
  testIgnore: "**/device/**",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  webServer: reuseExistingServer
    ? undefined
    : {
        command: webServerCommand,
        url: baseURL,
        env: {
          ...process.env,
          ENABLE_DEMO_FALLBACKS: process.env.ENABLE_DEMO_FALLBACKS || "true",
        },
        reuseExistingServer: true,
        timeout: 120_000,
      },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
