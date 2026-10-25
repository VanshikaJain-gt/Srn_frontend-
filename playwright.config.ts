import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for the SRN frontend (see e2e/README.md). Local, seeded, full suite.
 *   BASE_URL   frontend under test   (default http://localhost:3000)
 *   API_URL    backend under test    (default http://localhost:1121)
 * Uses the locally installed Google Chrome (channel "chrome"); set
 * E2E_BROWSER_CHANNEL=msedge, or to an empty value for Playwright's bundled Chromium.
 * The read-only live subset has its own config: playwright.live.config.ts.
 */
const channel = process.env.E2E_BROWSER_CHANNEL ?? "chrome";

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["live.spec.ts"],
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "e2e/.results/results.json" }]],
  outputDir: "e2e/.results/artifacts",
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chrome",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 720 },
        ...(channel ? { channel } : {}),
      },
    },
  ],
});
