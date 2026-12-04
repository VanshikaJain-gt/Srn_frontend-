import { expect, Page, test } from "@playwright/test";

import { api, hasNoHorizontalScroll, isoDate, loadSeed, newUser, ok, registerRunner, signIn, TestUser } from "./support/api";

/**
 * Strava UI against the backend's FAKE Strava client (profile test-fake-strava + STRAVA_FAKE_CLIENT=true,
 * see backend qa/README.md). Skipped when the backend runs without it. No request ever reaches strava.com:
 * the authorize page is intercepted in the browser.
 */
let athleteSeq = 0;
function newAthleteId() {
  athleteSeq += 1;
  return (Date.now() % 100_000_000) * 10 + athleteSeq;
}

async function stateFor(user: TestUser) {
  const { url } = await ok<{ url: string }>("GET", "/api/strava/authorize-url", user.token);
  return new URL(url).searchParams.get("state")!;
}

async function connectViaApi(user: TestUser, athleteId: number) {
  await ok("POST", "/api/strava/exchange", user.token, { code: `fake-ok-${athleteId}`, state: await stateFor(user) });
}

async function seedStrava(athleteId: number, activities: object[]) {
  await ok("PUT", `/api/admin/test/strava/athletes/${athleteId}/activities`, loadSeed().admin.token, activities);
}

function stravaRun(
  id: number,
  sportType: string,
  meters: number,
  minutes: number,
  dayOffset: number,
  name = "Run",
  time = "06:30",
  manual = false
) {
  return {
    manual,
    id,
    name,
    sportType,
    distanceMeters: meters,
    movingTimeSec: minutes * 60,
    elapsedTimeSec: minutes * 60 + 60,
    startDateLocal: `${isoDate(dayOffset)}T${time}:00Z`,
  };
}

const toast = (page: Page) => page.getByTestId("strava-toast");

test.describe("Strava", () => {
  test.beforeAll(async () => {
    const probe = await api("GET", "/api/admin/test/strava/stats", loadSeed().admin.token);
    test.skip(probe.status !== 200, "backend is not running with the fake Strava client");
  });

  test("Connect with Strava opens Strava's authorize page; callback connects; disconnect asks first", async ({ page }) => {
    const user = await newUser("StravaConnect");
    const athlete = newAthleteId();
    await signIn(page, user);
    await page.route("https://www.strava.com/oauth/authorize**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Strava (stub)</body></html>" })
    );

    await page.goto("/dashboard/strava");
    await expect(page.getByRole("heading", { name: "Not connected" })).toBeVisible();
    const connect = page.getByTestId("strava-connect-button");
    // official, unmodified Strava assets (developers.strava.com/guidelines)
    await expect(connect).toHaveAccessibleName("Connect with Strava");
    await expect(connect.locator("img")).toHaveAttribute("src", "/strava/btn_strava_connect_with_orange.svg");
    await expect(connect.locator("img")).toHaveAttribute("height", "48");
    expect(await hasNoHorizontalScroll(page)).toBe(true);

    await connect.click();
    await page.waitForURL(/www\.strava\.com\/oauth\/authorize/);
    const authorize = new URL(page.url());
    expect(authorize.searchParams.get("response_type")).toBe("code");
    expect(authorize.searchParams.get("scope")).toBe("read,activity:read_all");
    expect(authorize.searchParams.get("approval_prompt")).toBe("auto");
    expect(authorize.searchParams.get("redirect_uri")).toMatch(/\/strava\/callback$/);
    expect(authorize.searchParams.get("client_secret")).toBeNull();
    const state = authorize.searchParams.get("state")!;
    expect(state.length).toBeGreaterThan(20);

    // What Strava does after "Authorize"
    await page.goto(`/strava/callback?state=${encodeURIComponent(state)}&code=fake-ok-${athlete}&scope=read,activity:read_all`);
    await page.waitForURL(/\/dashboard\/strava$/);
    await expect(toast(page)).toHaveText(/Strava connected/);
    await expect(page.getByTestId("strava-athlete-name")).toHaveText("Fake Runner");
    await expect(page.getByTestId("powered-by-strava").first()).toBeVisible();
    await expect(page.getByTestId("powered-by-strava").first().getByRole("img", { name: "Powered by Strava" })).toHaveAttribute(
      "src",
      "/strava/api_logo_pwrdBy_strava_horiz_orange.svg"
    );
    await expect(page.getByTestId("strava-sync-panel")).toContainText("You need an active, paid (or free) challenge registration");

    // Disconnect uses the in-page dialog; "Keep connected" changes nothing
    await page.getByTestId("strava-disconnect").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Disconnect Strava?");
    await dialog.getByRole("button", { name: "Keep connected" }).click();
    await expect(page.getByTestId("strava-athlete-name")).toBeVisible();
    await page.getByTestId("strava-disconnect").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Disconnect" }).click();
    await expect(toast(page)).toHaveText(/Strava disconnected/);
    await expect(page.getByTestId("strava-connect-button")).toBeVisible();
    const status = await ok<{ connected: boolean }>("GET", "/api/strava/status", user.token);
    expect(status.connected).toBe(false);
  });

  test("callback: denied goes back with a notice; bad or missing values show the error page", async ({ page }) => {
    const user = await newUser("StravaCallback");
    const other = await newUser("StravaCallbackOther");
    await signIn(page, user);

    await page.goto("/strava/callback?error=access_denied&state=x");
    await page.waitForURL(/\/dashboard\/strava$/);
    await expect(toast(page)).toHaveText(/cancelled/);

    await page.goto("/strava/callback?code=fake-ok-1&state=not-a-valid-state");
    await expect(page.getByTestId("strava-callback-error")).toContainText("invalid or has expired");
    await expect(page.getByRole("link", { name: "Back to Strava settings" })).toHaveAttribute("href", "/dashboard/strava");

    // state started by another SRN account
    await page.goto(`/strava/callback?code=fake-ok-2&state=${encodeURIComponent(await stateFor(other))}`);
    await expect(page.getByTestId("strava-callback-error")).toContainText("different SRN account");

    // activity permission unticked on Strava
    await page.goto(`/strava/callback?code=fake-noscope-3&scope=read&state=${encodeURIComponent(await stateFor(user))}`);
    await expect(page.getByTestId("strava-callback-error")).toContainText("permission to read your Strava activities");

    await page.goto("/strava/callback");
    await expect(page.getByTestId("strava-callback-error")).toContainText("without a Strava response");
    const status = await ok<{ connected: boolean }>("GET", "/api/strava/status", user.token);
    expect(status.connected).toBe(false);
  });

  test("sync: summary, same-day fallback, manual-entry badge, cooldown; badge and View on Strava for owner + admin", async ({
    page,
    browser,
  }) => {
    const seed = loadSeed();
    const { user, registrationId } = await registerRunner(seed, "StravaSync");
    const athlete = newAthleteId();
    const base = athlete * 100;
    await connectViaApi(user, athlete);
    await seedStrava(athlete, [
      stravaRun(base + 1, "Run", 8000, 45, -2, "Long run"),
      stravaRun(base + 2, "Run", 3000, 20, -2, "Short run", "18:00"),
      stravaRun(base + 3, "Ride", 25000, 60, -3, "Bike"),
      stravaRun(base + 4, "TrailRun", 1000, 8, -4, "Too short"), // category minimum is 2 km
      stravaRun(base + 5, "Run", 600000, 45, -5, "Way too far"), // longest of the day fails (> 500 km) ...
      stravaRun(base + 6, "Run", 5000, 30, -5, "Typed in", "19:00", true), // ... next longest imported; Strava manual entry
    ]);

    await signIn(page, user);
    await page.goto("/dashboard/activities");
    const row = page.locator(`[data-testid="strava-sync-registration"][data-registration-id="${registrationId}"]`);
    await expect(row).toBeVisible();
    await row.getByTestId("strava-sync-button").click();

    const summary = row.getByTestId("strava-sync-summary");
    await expect(summary.getByTestId("strava-sync-imported")).toHaveText(/Imported 2 runs/);
    await expect(summary.locator('[data-code="NOT_LONGEST_ON_DATE"]')).toContainText("longer Strava run");
    await expect(summary.locator('[data-code="NOT_A_RUN"]')).toContainText("Ride");
    await expect(summary.locator('[data-code="INVALID"]')).toHaveCount(2);
    await expect(summary.locator('[data-code="INVALID"]').filter({ hasText: "minimum" })).toHaveCount(1);
    await expect(summary.locator('[data-code="INVALID"]').filter({ hasText: "500 km" })).toHaveCount(1);

    // cooldown: one sync per 2 minutes; every sync button is disabled and the wait is shown
    await expect(page.getByTestId("strava-sync-wait")).toBeVisible();
    await expect(row.getByTestId("strava-sync-button")).toBeDisabled();
    await expect(row.getByTestId("strava-sync-button")).toHaveText(/Sync again in \d+s/);
    const firstWait = Number(await page.getByTestId("strava-sync-wait-seconds").innerText());
    expect(firstWait).toBeGreaterThan(100);
    expect(firstWait).toBeLessThanOrEqual(120);
    await expect.poll(async () => Number(await page.getByTestId("strava-sync-wait-seconds").innerText())).toBeLessThan(firstWait);
    const second = await api("POST", `/api/strava/sync?registrationId=${registrationId}`, user.token);
    expect(second.status).toBe(429);

    // the imported runs appear as PENDING with the Strava badge and link (owner)
    const stravaRows = page.getByTestId("activity-row").filter({ has: page.getByTestId("strava-badge") });
    await expect(stravaRows).toHaveCount(2);
    const runRow = stravaRows.filter({ has: page.locator(`a[href="https://www.strava.com/activities/${base + 1}"]`) });
    await expect(runRow).toContainText("PENDING");
    await expect(runRow.getByTestId("strava-view-link")).toHaveText("View on Strava");
    await expect(runRow.getByTestId("strava-manual-badge")).toHaveCount(0);
    const manualRow = stravaRows.filter({ has: page.locator(`a[href="https://www.strava.com/activities/${base + 6}"]`) });
    await expect(manualRow.getByTestId("strava-manual-badge")).toHaveText("Strava: Manual entry");
    await expect(manualRow).toContainText("PENDING");

    // after the cooldown (reset by the fake controls), syncing again imports nothing
    await ok("POST", "/api/admin/test/strava/sync-cooldown/reset", seed.admin.token);
    await page.reload();
    await expect(row.getByTestId("strava-sync-button")).toBeEnabled();
    await row.getByTestId("strava-sync-button").click();
    await expect(row.getByTestId("strava-sync-imported")).toHaveText("No new runs to import.");
    await expect(row.locator('[data-code="ALREADY_IMPORTED"]')).toHaveCount(2);

    // admin sees the badge and the Strava link
    const runs = await ok<{ id: number; stravaActivityId: string | null }[]>("GET", "/api/activities/me", user.token);
    const imported = runs.find((r) => r.stravaActivityId === String(base + 1))!;
    const manualEntry = runs.find((r) => r.stravaActivityId === String(base + 6))!;
    // separate browser context: the runner's sign-in script must not apply to the admin
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await signIn(adminPage, seed.admin);
    await adminPage.goto("/admin/activities");
    const card = adminPage.locator(`[data-testid="admin-activity"][data-activity-id="${imported.id}"]`);
    await expect(card.getByTestId("strava-badge")).toBeVisible();
    await expect(card.getByTestId("strava-view-link")).toHaveAttribute("href", `https://www.strava.com/activities/${base + 1}`);
    await expect(card.getByTestId("strava-manual-badge")).toHaveCount(0);
    const manualCard = adminPage.locator(`[data-testid="admin-activity"][data-activity-id="${manualEntry.id}"]`);
    await expect(manualCard.getByTestId("strava-manual-badge")).toHaveText("Strava: Manual entry");
    await adminContext.close();
  });

  test("not connected: activities page points to Strava settings; public leaderboard shows no Strava details", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "StravaPrivacy");
    const athlete = newAthleteId();
    await connectViaApi(user, athlete);
    await seedStrava(athlete, [stravaRun(athlete * 100 + 7, "Run", 6000, 35, -5, "Secret morning route", "06:30", true)]);
    const regs = await ok<{ id: number; challengeId: number }[]>("GET", "/api/registrations/me", user.token);
    await ok("POST", `/api/strava/sync?registrationId=${regs[0].id}`, user.token);
    const runs = await ok<{ id: number }[]>("GET", "/api/activities/me", user.token);
    await ok("PUT", `/api/admin/activities/${runs[0].id}/verify`, seed.admin.token);

    await page.goto(`/challenges/${seed.challenge.id}`);
    const body = await page.locator("body").innerText();
    expect(body).not.toContain("Secret morning route");
    expect(body).not.toContain("Manual entry");
    expect(await page.locator('a[href*="strava.com/activities"]').count()).toBe(0);
    expect(await page.getByTestId("strava-manual-badge").count()).toBe(0);
    await page.goto("/results");
    expect(await page.locator("body").innerText()).not.toContain("Secret morning route");
    expect(await page.locator("body").innerText()).not.toContain("Manual entry");
    expect(await page.locator('a[href*="strava.com/activities"]').count()).toBe(0);

    const fresh = await newUser("StravaNone");
    await ok("POST", "/api/registrations", fresh.token, {
      challengeId: seed.challenge.id,
      categoryId: seed.challenge.freeCategoryId,
    });
    await signIn(page, fresh);
    await page.goto("/dashboard/activities");
    await expect(page.getByTestId("strava-sync-panel")).toContainText("Connect your Strava account first.");
    await page.getByRole("link", { name: "Go to Strava settings" }).click();
    await page.waitForURL(/\/dashboard\/strava$/);
    await expect(page.getByTestId("strava-connect-button")).toBeVisible();
  });

  test("cooldown comes from the server: after a sync elsewhere, the page opens with buttons disabled and a countdown", async ({
    page,
  }) => {
    const seed = loadSeed();
    const { user, registrationId } = await registerRunner(seed, "StravaCooldown");
    const athlete = newAthleteId();
    await connectViaApi(user, athlete);
    await seedStrava(athlete, [stravaRun(athlete * 100 + 1, "Run", 5000, 30, -1, "Morning")]);
    await ok("POST", `/api/strava/sync?registrationId=${registrationId}`, user.token);

    await signIn(page, user);
    await page.goto("/dashboard/activities");
    const button = page.locator(`[data-testid="strava-sync-registration"][data-registration-id="${registrationId}"]`)
      .getByTestId("strava-sync-button");
    await expect(button).toBeDisabled();
    await expect(page.getByTestId("strava-sync-wait")).toContainText("You can sync again in");
    const blocked = await api("POST", `/api/strava/sync?registrationId=${registrationId}`, user.token);
    expect(blocked.status).toBe(429);
    expect(JSON.stringify(blocked.body)).toMatch(/try again in \d+ seconds?/);

    await ok("POST", "/api/admin/test/strava/sync-cooldown/reset", seed.admin.token);
    await page.reload();
    await expect(button).toBeEnabled();
    await expect(page.getByTestId("strava-sync-wait")).toHaveCount(0);
  });
});
