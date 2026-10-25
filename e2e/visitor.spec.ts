import { expect, test } from "@playwright/test";

import { loadSeed } from "./support/api";

const PUBLIC_PAGES = [
  "/",
  "/about",
  "/challenges",
  "/events",
  "/gallery",
  "/results",
  "/contact",
  "/terms",
  "/privacy",
  "/login",
  "/register",
  "/forgot-password",
];

test.describe("visitor", () => {
  for (const path of PUBLIC_PAGES) {
    test(`page ${path} loads without errors`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const response = await page.goto(path);
      expect(response?.status(), `${path} status`).toBe(200);
      await expect(page.locator("body")).not.toContainText("This page went off-route");
      await expect(page.locator("body")).not.toContainText("We tripped on this page");
      expect(errors, `uncaught errors on ${path}`).toEqual([]);
    });
  }

  test("tab title uses the brand name", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Sunrise Runners Network/);
    await expect(page).not.toHaveTitle(/Sunrisers/);
  });

  test("every internal link on home, header and footer resolves (no 404)", async ({ page, request }) => {
    const seen = new Set<string>();
    for (const start of ["/", "/challenges", "/events"]) {
      await page.goto(start);
      const hrefs = await page.$$eval("a[href]", (links) =>
        links.map((link) => link.getAttribute("href") || "").filter((href) => href.startsWith("/"))
      );
      hrefs.forEach((href) => seen.add(href.split("#")[0] || "/"));
    }
    expect(seen.size).toBeGreaterThan(5);
    const broken: string[] = [];
    for (const href of seen) {
      const response = await request.get(href);
      if (response.status() >= 400) broken.push(`${href} -> ${response.status()}`);
    }
    expect(broken).toEqual([]);
  });

  test("footer: Challenges link, no Digital Badges / Training Programs (T8)", async ({ page }) => {
    await page.goto("/");
    const footer = page.locator("footer");
    await expect(footer.getByRole("link", { name: "Challenges", exact: true })).toHaveAttribute("href", "/challenges");
    await expect(footer).not.toContainText("Digital Badges");
    await expect(footer).not.toContainText("Training Programs");
  });

  test("unknown URL shows the custom 404 page with a link home (G15)", async ({ page }) => {
    const response = await page.goto("/this-page-does-not-exist-e2e");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "This page went off-route" })).toBeVisible();
    await page.getByRole("link", { name: "Back to home" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("public gallery shows the event title, not 'Event #id' (T7)", async ({ page }) => {
    const seed = loadSeed();
    await page.goto("/gallery");
    await expect(page.getByText(seed.galleryEvent.title).first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(`Event #${seed.galleryEvent.id}`);
  });

  test("challenge list and detail show the seeded challenge", async ({ page }) => {
    const seed = loadSeed();
    await page.goto("/challenges");
    await expect(page.getByText(seed.challenge.title).first()).toBeVisible();
    await page.goto(`/challenges/${seed.challenge.id}`);
    await expect(page.getByText(seed.challenge.title).first()).toBeVisible();
    await expect(page.getByText("Paid 10K").first()).toBeVisible();
    await expect(page.getByText("Free 5K").first()).toBeVisible();
  });

  test("external event shows the organizer's registration link", async ({ page }) => {
    const seed = loadSeed();
    await page.goto(`/events/${seed.externalEvent.id}`);
    await expect(page.getByText(seed.externalEvent.title).first()).toBeVisible();
    await expect(page.locator(`a[href="${seed.externalEvent.url}"]`).first()).toBeVisible();
  });

  test("non-admin and visitors cannot use /admin", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).not.toHaveURL(/\/admin\/dashboard/);
    await expect(page.locator("body")).not.toContainText("Admin Panel");
  });
});
