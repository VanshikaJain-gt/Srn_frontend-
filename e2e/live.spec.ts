import { expect, test } from "@playwright/test";

/**
 * Read-only / non-destructive checks for a deployed site. Nothing here creates data,
 * except the optional signed-in run log, which deletes nothing and is clearly labelled
 * (admin can reject it). Signed-in checks run only when test-account env vars are set.
 */
const API_URL = process.env.API_URL || "";
const runner = { email: process.env.E2E_LIVE_RUNNER_EMAIL, password: process.env.E2E_LIVE_RUNNER_PASSWORD };
const admin = { email: process.env.E2E_LIVE_ADMIN_EMAIL, password: process.env.E2E_LIVE_ADMIN_PASSWORD };

const PUBLIC_PAGES = ["/", "/about", "/challenges", "/events", "/gallery", "/results", "/contact", "/terms", "/privacy", "/login", "/register"];

test.describe("live (read-only)", () => {
  test.beforeAll(() => {
    if (!process.env.BASE_URL || !API_URL) throw new Error("Set BASE_URL and API_URL for the live run");
  });

  test("backend health", async ({ request }) => {
    const response = await request.get(`${API_URL}/api/health`);
    expect(response.status()).toBe(200);
  });

  for (const path of PUBLIC_PAGES) {
    test(`page ${path} loads`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator("body")).not.toContainText("We tripped on this page");
      expect(errors).toEqual([]);
    });
  }

  test("brand title, footer links and custom 404", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Sunrise Runners Network/);
    const footer = page.locator("footer");
    await expect(footer.getByRole("link", { name: "Challenges", exact: true })).toBeVisible();
    await expect(footer).not.toContainText("Digital Badges");
    const notFound = await page.goto("/no-such-page-live-check");
    expect(notFound?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "This page went off-route" })).toBeVisible();
  });

  test("internal links on home, challenges and events resolve", async ({ page, request }) => {
    const seen = new Set<string>();
    for (const start of ["/", "/challenges", "/events"]) {
      await page.goto(start);
      (await page.$$eval("a[href]", (links) => links.map((l) => l.getAttribute("href") || "")))
        .filter((href) => href.startsWith("/"))
        .forEach((href) => seen.add(href.split("#")[0] || "/"));
    }
    const broken: string[] = [];
    for (const href of seen) {
      const response = await request.get(href);
      if (response.status() >= 400) broken.push(`${href} -> ${response.status()}`);
    }
    expect(broken).toEqual([]);
  });

  test("public API is read-only for anonymous users (G12)", async ({ request }) => {
    expect((await request.post(`${API_URL}/api/challenges`, { data: {} })).status()).toBe(401);
    expect((await request.get(`${API_URL}/api/challenges`)).status()).toBe(200);
    expect((await request.get(`${API_URL}/api/challenges/999999/winners`)).status()).toBe(404);
  });

  test("runner: sign in, Log a Run with link proof, Logout", async ({ page }) => {
    test.skip(!runner.email || !runner.password, "E2E_LIVE_RUNNER_EMAIL/PASSWORD not set");
    await page.goto("/login");
    await page.locator("#email").fill(runner.email!);
    await page.locator("#password").fill(runner.password!);
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
    await page.goto("/dashboard/activities");
    const select = page.getByLabel("Challenge Registration");
    test.skip((await select.locator("option").count()) < 2, "test runner has no paid/free challenge registration");
    await page.getByLabel("Distance (km)").fill("2.5");
    await page.getByLabel("Duration (minutes)").fill("20");
    await page.getByLabel("Caption (optional)").fill("Automated live check - please reject");
    await page.getByLabel("Proof link").fill("https://www.strava.com/activities/1");
    await page.getByRole("button", { name: "Submit Run" }).click();
    await expect(page.getByText(/Run submitted|already been submitted/)).toBeVisible();
    await page.getByRole("button", { name: "Logout" }).first().click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("admin: sign in and view activities with proof links", async ({ page }) => {
    test.skip(!admin.email || !admin.password, "E2E_LIVE_ADMIN_EMAIL/PASSWORD not set");
    await page.goto("/login");
    await page.locator("#email").fill(admin.email!);
    await page.locator("#password").fill(admin.password!);
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(/\/admin/, { timeout: 30_000 });
    await page.goto("/admin/activities");
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.getByText(/View Proof|No proof/).first()).toBeVisible();
  });
});
