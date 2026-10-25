import { expect, Page, test } from "@playwright/test";

import {
  isoDate,
  loadSeed,
  mockCloudinary,
  newUser,
  ok,
  PNG_1X1,
  registerRunner,
  signIn,
} from "./support/api";

async function fillRun(page: Page, opts: { date?: string; km?: string; minutes?: string }) {
  if (opts.date !== undefined) await page.getByLabel("Run Date").fill(opts.date);
  if (opts.km !== undefined) await page.getByLabel("Distance (km)").fill(opts.km);
  if (opts.minutes !== undefined) await page.getByLabel("Duration (minutes)").fill(opts.minutes);
}

const submit = (page: Page) => page.getByRole("button", { name: "Submit Run" });
const submitError = (page: Page) => page.locator("form [role=alert]").filter({ hasNotText: /^$/ });

async function myActivities(token: string) {
  return ok<{ id: number; activityDate: string; proofUrl: string | null; rejectionReason: string | null }[]>(
    "GET",
    "/api/activities/me",
    token
  );
}

test.describe("Log a Run", () => {
  test("dropdown lists only paid or free registrations", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("Dropdown");
    const free = await ok<{ id: number }>("POST", "/api/registrations", user.token, {
      challengeId: seed.challenge.id,
      categoryId: seed.challenge.freeCategoryId,
    });
    // an unpaid event registration must never appear (events are not challenges)
    await ok("POST", "/api/registrations", user.token, { eventId: seed.paidEvent.id });
    await signIn(page, user);
    await page.goto("/dashboard/activities");
    const options = page.getByLabel("Challenge Registration").locator("option");
    await expect(options).toHaveCount(2); // placeholder + the free registration
    await expect(options.nth(1)).toHaveAttribute("value", String(free.id));
  });

  test("unpaid paid registration: no dropdown option, hint to pay", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "Unpaid", { category: "paid", pay: false });
    await signIn(page, user);
    await page.goto("/dashboard/activities");
    await expect(page.getByText(/Complete the payment/)).toBeVisible();
    await expect(submit(page)).toBeDisabled();
  });

  test("proof is required, bad links are rejected, link proof is saved exactly", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "LinkProof");
    await signIn(page, user);
    await page.goto("/dashboard/activities");
    await fillRun(page, { date: isoDate(-1), km: "5", minutes: "30" });

    await submit(page).click();
    await expect(page.getByText("Proof is required: paste a link to your run.")).toBeVisible();
    await expect(page.getByText("Please fix the highlighted fields.")).toBeInViewport();

    await page.getByLabel("Proof link").fill("javascript:alert(1)");
    await submit(page).click();
    await expect(page.getByText("The proof link must start with http:// or https://.")).toBeVisible();

    const link = "https://www.strava.com/activities/987654321";
    await page.getByLabel("Proof link").fill(link);
    await submit(page).click();
    await expect(page.getByText(/Run submitted/)).toBeVisible();
    const runs = await myActivities(user.token);
    expect(runs).toHaveLength(1);
    expect(runs[0].proofUrl).toBe(link);
    await expect(page.getByRole("link", { name: /View proof/ })).toHaveAttribute("href", link);
  });

  test("screenshot proof via (mocked) Cloudinary; GIF and 6 MB files are rejected", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "ShotProof");
    const uploads = await mockCloudinary(page);
    await signIn(page, user);
    await page.goto("/dashboard/activities");
    await fillRun(page, { date: isoDate(-2), km: "6", minutes: "36" });
    await page.getByRole("radio", { name: "Upload screenshot" }).click();

    const file = page.getByLabel("Proof screenshot");
    await file.setInputFiles({ name: "run.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
    await expect(page.getByText("Image must be a JPG, PNG or WEBP file.")).toBeVisible();
    await file.setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(6 * 1024 * 1024) });
    await expect(page.getByText("Image must be 5 MB or smaller.")).toBeVisible();
    expect(uploads).toHaveLength(0);

    await file.setInputFiles({ name: "run.png", mimeType: "image/png", buffer: PNG_1X1 });
    await expect(page.getByText("✓ Screenshot uploaded: run.png")).toBeVisible();
    await submit(page).click();
    await expect(page.getByText(/Run submitted/)).toBeVisible();
    const runs = await myActivities(user.token);
    expect(runs[0].proofUrl).toBe(uploads[0]);
  });

  test("T2: an earlier screenshot is never sent when the runner chose a link", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "T2");
    const uploads = await mockCloudinary(page);
    await signIn(page, user);
    await page.goto("/dashboard/activities");

    // 1) screenshot run that FAILS (future date is blocked client-side -> use a server failure: duplicate)
    await ok("POST", "/api/activities", user.token, {
      challengeId: seed.challenge.id,
      activityDate: isoDate(-3),
      distanceKm: 5,
      durationSec: 1800,
      proofUrl: "https://www.strava.com/activities/1",
    });
    await fillRun(page, { date: isoDate(-3), km: "5", minutes: "30" });
    await page.getByRole("radio", { name: "Upload screenshot" }).click();
    await page.getByLabel("Proof screenshot").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG_1X1 });
    await expect(page.getByText("✓ Screenshot uploaded: a.png")).toBeVisible();
    await submit(page).click();
    await expect(page.getByText(/already been submitted for this challenge on this date/)).toBeVisible();
    await expect(page.getByText(/attach the screenshot again/)).toBeVisible();
    await expect(page.getByText("✓ Screenshot uploaded")).toHaveCount(0); // image state cleared on failure

    // 2) switch to a link and change the date: exactly the link must be saved
    await page.getByRole("radio", { name: "Paste a link" }).click();
    const link = "https://www.strava.com/activities/2222";
    await page.getByLabel("Proof link").fill(link);
    await fillRun(page, { date: isoDate(-4) });
    await submit(page).click();
    await expect(page.getByText(/Run submitted/)).toBeVisible();
    const runs = await myActivities(user.token);
    const saved = runs.find((run) => run.activityDate === isoDate(-4));
    expect(saved?.proofUrl).toBe(link);
    expect(uploads.length).toBe(1);
    expect(runs.some((run) => run.proofUrl === uploads[0])).toBe(false);
  });

  test("client checks: future date, over 500 km, over 24 hours", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "Limits");
    await signIn(page, user);
    await page.goto("/dashboard/activities");
    await page.getByLabel("Proof link").fill("https://www.strava.com/activities/3");

    await fillRun(page, { date: isoDate(1), km: "5", minutes: "30" });
    await submit(page).click();
    await expect(page.getByText("The run date cannot be in the future.")).toBeVisible();

    await fillRun(page, { date: isoDate(-1), km: "600", minutes: "30" });
    await submit(page).click();
    await expect(page.getByText("Distance must be at most 500 km.")).toBeVisible();

    await fillRun(page, { km: "5", minutes: "1500" });
    await submit(page).click();
    await expect(page.getByText(/Duration must be at most 24 hours/)).toBeVisible();
    expect(await myActivities(user.token)).toHaveLength(0);
  });

  test("server rules shown near Submit: category min distance and max pace, duplicate date", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "Rules");
    await signIn(page, user);
    await page.goto("/dashboard/activities");
    await page.getByLabel("Proof link").fill("https://www.strava.com/activities/4");

    await fillRun(page, { date: isoDate(-1), km: "1", minutes: "10" });
    await submit(page).click();
    await expect(submitError(page)).toContainText("below the minimum of 2 km per activity");
    await expect(submitError(page)).toBeInViewport();

    await fillRun(page, { km: "3", minutes: "60" });
    await submit(page).click();
    await expect(submitError(page)).toContainText("slower than the maximum of 10 min/km");

    await fillRun(page, { km: "5", minutes: "30" });
    await submit(page).click();
    await expect(page.getByText(/Run submitted/)).toBeVisible();

    await page.getByLabel("Proof link").fill("https://www.strava.com/activities/5");
    await fillRun(page, { km: "5", minutes: "30" });
    await submit(page).click();
    await expect(submitError(page)).toContainText("already been submitted for this challenge on this date");
    await expect(submitError(page)).not.toContainText(/[a-z]+[A-Z]\w*:/);
  });

  test("rejected run shows the reason, and the same date can be logged again", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "Resubmit");
    const run = await ok<{ id: number }>("POST", "/api/activities", user.token, {
      challengeId: seed.challenge.id,
      activityDate: isoDate(-5),
      distanceKm: 5,
      durationSec: 1800,
      proofUrl: "https://www.strava.com/activities/6",
    });
    await ok("PUT", `/api/admin/activities/${run.id}/reject`, seed.admin.token, { reason: "Proof does not show distance" });
    await signIn(page, user);
    await page.goto("/dashboard/activities");
    await expect(page.getByText("Rejection reason: Proof does not show distance")).toBeVisible();

    await page.getByLabel("Proof link").fill("https://www.strava.com/activities/7");
    await fillRun(page, { date: isoDate(-5), km: "5", minutes: "30" });
    await submit(page).click();
    await expect(page.getByText(/Run submitted/)).toBeVisible();
  });
});
