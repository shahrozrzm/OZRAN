import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
// E2E_BROWSERS=firefox and/or webkit runs those engines instead of the default Chromium projects (used by the
// browser-matrix workflow; this container only has Chromium installed).
const extra = (process.env.E2E_BROWSERS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "off", reducedMotion: "reduce" },
  projects: [
    ...(extra.length ? [] : [
      { name: "desktop", use: { ...devices["Desktop Chrome"] } },
      { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /(smoke|redesign)\.spec\.ts/ },
    ]),
    ...(extra.includes("firefox") ? [{ name: "firefox", use: { ...devices["Desktop Firefox"] } }] : []),
    ...(extra.includes("webkit") ? [
      { name: "webkit", use: { ...devices["Desktop Safari"] } },
      { name: "mobile-safari", use: { ...devices["iPhone 13"] }, testMatch: /(smoke|redesign)\.spec\.ts/ },
    ] : []),
  ],
  // Starts a server unless one is already running (E2E_BASE_URL skips this entirely). E2E_SERVER_COMMAND lets CI run a
  // production build instead of the dev server.
  webServer: process.env.E2E_BASE_URL ? undefined : { command: process.env.E2E_SERVER_COMMAND ?? "npm run dev", url: baseURL, reuseExistingServer: true, timeout: 900_000 },
});
