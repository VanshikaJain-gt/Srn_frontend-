import { defineConfig, devices } from "@playwright/test";

/**
 * Read-only / non-destructive checks against a deployed site (e2e/live.spec.ts).
 *   BASE_URL  e.g. https://srn-frontend-five.vercel.app   (required)
 *   API_URL   e.g. https://srn-backend-bz74.onrender.com  (required)
 * Optional, for the signed-in checks (a dedicated TEST account, never a real one):
 *   E2E_LIVE_RUNNER_EMAIL / E2E_LIVE_RUNNER_PASSWORD
 *   E2E_LIVE_ADMIN_EMAIL  / E2E_LIVE_ADMIN_PASSWORD
 */
const channel = process.env.E2E_BROWSER_CHANNEL ?? "chrome";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["live.spec.ts"],
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  retries: 1,
  reporter: [["list"], ["json", { outputFile: "e2e/.results/live-results.json" }]],
  outputDir: "e2e/.results/live-artifacts",
  use: {
    baseURL: process.env.BASE_URL,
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
