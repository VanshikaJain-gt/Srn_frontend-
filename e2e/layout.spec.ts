import { expect, test } from "@playwright/test";

import { hasNoHorizontalScroll, loadSeed, logRun, ok, registerRunner, signIn } from "./support/api";

const DASHBOARD_PAGES = [
  "/dashboard",
  "/dashboard/profile",
  "/dashboard/registrations",
  "/dashboard/activities",
  "/dashboard/strava",
  "/dashboard/achievements",
  "/dashboard/settings",
];

const ADMIN_PAGES = [
  "/admin/dashboard",
  "/admin/challenges",
  "/admin/events",
  "/admin/registrations",
  "/admin/payments",
  "/admin/activities",
  "/admin/results",
  "/admin/gallery",
  "/admin/users",
  "/admin/settings",
];

const PUBLIC_PAGES = ["/", "/challenges", "/events", "/gallery", "/results", "/about", "/contact", "/login", "/register"];

test.describe("layout", () => {
  test("Logout, Challenges and Events are reachable on every dashboard page at 1280x720", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "Layout");
    await page.setViewportSize({ width: 1280, height: 720 });
    await signIn(page, user);
    for (const path of DASHBOARD_PAGES) {
      await page.goto(path);
      const aside = page.locator("aside");
      await expect(aside, path).toHaveCount(1);
      const logout = aside.getByRole("button", { name: "Logout" });
      await logout.scrollIntoViewIfNeeded();
      await expect(logout, `${path} logout`).toBeInViewport();
      await expect(aside.getByRole("link", { name: "Challenges" })).toHaveAttribute("href", "/challenges");
      await expect(aside.getByRole("link", { name: "Events" })).toHaveAttribute("href", "/events");
    }
  });

  test("runner pages at 390x844: no horizontal scroll, Logout in the top bar", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "Mobile");
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, user);
    for (const path of DASHBOARD_PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await hasNoHorizontalScroll(page), `${path} horizontal scroll`).toBe(true);
      await expect(page.getByRole("button", { name: "Logout" }).first(), path).toBeVisible();
    }
  });

  test("public pages at 390x844: no horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of PUBLIC_PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await hasNoHorizontalScroll(page), `${path} horizontal scroll`).toBe(true);
    }
  });

  test("admin pages at 390x844: no horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, loadSeed().admin);
    for (const path of ADMIN_PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await hasNoHorizontalScroll(page), `${path} horizontal scroll`).toBe(true);
    }
  });

  test("dashboard stats count verified runs only; achievements page lists verified runs", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "Stats");
    const verified = await logRun(user, seed.challenge.id, -1, 7, 42);
    await logRun(user, seed.challenge.id, -2, 9, 54); // pending, must not count
    await ok("PUT", `/api/admin/activities/${verified.id}/verify`, seed.admin.token);

    await signIn(page, user);
    await page.goto("/dashboard");
    const totalRuns = page.getByText("Total Runs").locator("xpath=..");
    await expect(totalRuns).toContainText("1");
    await expect(page.getByText("Monthly Distance").locator("xpath=..")).toContainText(/7\.0/);

    await page.goto("/dashboard/achievements");
    await expect(page.locator("main")).toContainText("7");
    await expect(page.locator("main")).not.toContainText("16");
  });
});
