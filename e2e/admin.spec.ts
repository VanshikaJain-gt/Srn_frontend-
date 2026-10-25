import { expect, Page, test } from "@playwright/test";

import {
  api,
  isoDate,
  loadSeed,
  logRun,
  mockCloudinary,
  newUser,
  ok,
  PNG_1X1,
  razorpaySignature,
  registerRunner,
  RUN,
  signIn,
} from "./support/api";

async function asAdmin(page: Page) {
  await signIn(page, loadSeed().admin);
}

test.describe("admin", () => {
  test("activities: View Proof opens the runner's link, verify, reject with reason (dialog)", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "AdmAct");
    const link = `https://www.strava.com/activities/${Date.now()}`;
    const runA = await logRun(user, seed.challenge.id, -6, 5, 30, link);
    const runB = await logRun(user, seed.challenge.id, -7, 5, 30);
    await asAdmin(page);
    await page.goto("/admin/activities");

    const cardA = page.locator(`[data-testid="admin-activity"][data-activity-id="${runA.id}"]`);
    await expect(cardA.getByRole("link", { name: /View Proof/ })).toHaveAttribute("href", link);
    await expect(cardA.getByRole("link", { name: /View Proof/ })).toHaveAttribute("target", "_blank");
    await cardA.getByRole("button", { name: "Verify" }).click();
    await expect(cardA).toContainText("VERIFIED");

    const cardB = page.locator(`[data-testid="admin-activity"][data-activity-id="${runB.id}"]`);
    await cardB.getByRole("button", { name: "Reject" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Reject activity" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Reason is required.");
    await dialog.getByLabel("Reason").fill("Screenshot is unreadable");
    await dialog.getByRole("button", { name: "Reject activity" }).click();
    await expect(cardB).toContainText("Rejection reason: Screenshot is unreadable");

    const runs = await ok<{ id: number; rejectionReason: string | null }[]>("GET", "/api/activities/me", user.token);
    expect(runs.find((run) => run.id === runB.id)?.rejectionReason).toBe("Screenshot is unreadable");
  });

  test("old activities without proof show 'No proof'", async ({ page }) => {
    await asAdmin(page);
    await page.goto("/admin/activities");
    // the audit DB has activities from before proof was required
    await expect(page.getByText("No proof").first()).toBeVisible();
  });

  test("leaderboard: verified only, ties share a rank, category filter, cancelled registration excluded (T9)", async ({ page }) => {
    const seed = loadSeed();
    // isolated challenge so ranks are predictable
    const challenge = await ok<{ id: number; title: string; categories: { id: number }[] }>(
      "POST",
      "/api/admin/challenges",
      seed.admin.token,
      {
        title: `E2E Board ${RUN}`,
        description: "leaderboard test",
        startDate: isoDate(-10),
        endDate: isoDate(10),
        categories: [
          { name: "Board Free", categoryType: "DISTANCE_TARGET", targetKm: 50, fee: 0, activityType: "RUN", minDistancePerActivityKm: 1, maxPaceMinPerKm: 15 },
          { name: "Board Paid", categoryType: "DISTANCE_TARGET", targetKm: 50, fee: 99, activityType: "RUN", minDistancePerActivityKm: 1, maxPaceMinPerKm: 15 },
        ],
      }
    );
    await ok("PUT", `/api/admin/challenges/${challenge.id}/status?status=ACTIVE`, seed.admin.token);
    const [freeCat, paidCat] = challenge.categories.map((c) => c.id);
    const join = async (tag: string, categoryId: number, pay: boolean) => {
      const user = await newUser(tag);
      const reg = await ok<{ id: number }>("POST", "/api/registrations", user.token, { challengeId: challenge.id, categoryId });
      if (pay) {
        await ok("POST", "/api/admin/payments/manual", seed.admin.token, { registrationId: reg.id, mode: "CASH", txnReference: `B-${reg.id}` });
      }
      return { user, reg };
    };
    const verified = async (user: { token: string }, dateOffset: number, km: number) => {
      const run = await logRun(user as never, challenge.id, dateOffset, km, km * 6);
      await ok("PUT", `/api/admin/activities/${run.id}/verify`, seed.admin.token);
      return run;
    };

    const a = await join("BoardA", freeCat, false);
    const b = await join("BoardB", paidCat, true);
    const c = await join("BoardC", freeCat, false);
    const d = await join("BoardD", freeCat, false);
    await verified(a.user, -1, 10);
    await verified(b.user, -1, 10); // tie with A
    await verified(c.user, -1, 4);
    await logRun(c.user, challenge.id, -2, 30, 180); // NOT verified: must not count
    await verified(d.user, -1, 50);
    await ok("PUT", `/api/registrations/${d.reg.id}/cancel`, d.user.token);
    await ok("POST", "/api/registrations", d.user.token, { challengeId: challenge.id, categoryId: freeCat }); // T9

    const board = await ok<{ userId: number; rank: number; totalVerifiedKm: number }[]>(
      "GET",
      `/api/challenges/${challenge.id}/leaderboard`
    );
    expect(board.map((e) => [e.userId, e.rank, Number(e.totalVerifiedKm)])).toEqual(
      expect.arrayContaining([
        [a.user.id, 1, 10],
        [b.user.id, 1, 10],
        [c.user.id, 3, 4],
      ])
    );
    expect(board).toHaveLength(3); // D's run under the cancelled registration does not count

    await page.goto("/results");
    await page.locator("select#challenge").selectOption(String(challenge.id));
    await expect(page.getByText(a.user.name).first()).toBeVisible();
    await expect(page.getByText(b.user.name).first()).toBeVisible();
    await expect(page.getByText(d.user.name)).toHaveCount(0);

    const freeOnly = await ok<{ userId: number }[]>("GET", `/api/challenges/${challenge.id}/leaderboard?categoryId=${freeCat}`);
    expect(freeOnly.map((e) => e.userId).sort()).toEqual([a.user.id, c.user.id].sort());
  });

  test("winners: declare, edit, remove (dialog), and the public Results page follows", async ({ page }) => {
    const seed = loadSeed();
    const { user } = await registerRunner(seed, "Winner");
    const run = await logRun(user, seed.challenge.id, -8, 12, 70);
    await ok("PUT", `/api/admin/activities/${run.id}/verify`, seed.admin.token);

    await asAdmin(page);
    await page.goto("/admin/results");
    await page.locator("select").first().selectOption(String(seed.challenge.id));
    const row = page.locator(`[data-testid="admin-leaderboard-row"][data-user-id="${user.id}"]`);
    await row.getByRole("button", { name: "Pick" }).click();
    await page.getByRole("button", { name: "Declare Winner" }).click();
    await expect(page.getByText("Winner declared.")).toBeVisible();

    const winner = page.locator('[data-testid="admin-winner"]').filter({ hasText: user.name });
    await expect(winner).toBeVisible();
    await winner.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("heading", { name: `Edit Winner: ${user.name}` })).toBeVisible();
    const form = page.locator("#declare-winner");
    await form.locator("select").selectOption("SPECIAL_RECOGNITION");
    await form.locator("input").nth(2).fill("Most consistent runner");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Winner updated.")).toBeVisible();
    await expect(winner).toContainText("Special Recognition");
    await expect(winner).toContainText("Most consistent runner");

    await page.goto("/results");
    await page.locator("select#challenge").selectOption(String(seed.challenge.id));
    await expect(page.getByText(user.name).first()).toBeVisible();

    await page.goto("/admin/results");
    await page.locator("select").first().selectOption(String(seed.challenge.id));
    await winner.getByRole("button", { name: "Remove" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove winner" }).click();
    await expect(winner).toHaveCount(0);
  });

  test("challenges: create, edit and delete through the UI", async ({ page }) => {
    await asAdmin(page);
    await page.goto("/admin/challenges");
    await page.getByRole("button", { name: /Add Challenge/ }).first().click();
    const title = `E2E UI Challenge ${RUN}`;
    await page.getByPlaceholder("e.g. September Sunrise Challenge").fill(title);
    const dates = page.locator("form input[type=date]");
    await dates.nth(0).fill(isoDate(1));
    await dates.nth(1).fill(isoDate(30));
    await page.getByPlaceholder("Describe the challenge...").fill("Created by the E2E suite with a long description to check wrapping.");
    await page.getByPlaceholder("e.g. Novice").fill("UI 5K");
    await page.getByPlaceholder("50", { exact: true }).fill("40");
    await page.getByPlaceholder("499", { exact: true }).fill("0");
    await page.getByPlaceholder("2", { exact: true }).fill("2");
    await page.getByPlaceholder("8", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Create Challenge" }).click();
    const row = page.locator('[data-testid="admin-challenge-row"]').filter({ hasText: title });
    await expect(row).toBeVisible();

    await row.locator('button[title="Edit challenge"]').click();
    await page.getByPlaceholder("e.g. September Sunrise Challenge").fill(`${title} (edited)`);
    await page.getByRole("button", { name: "Update Challenge" }).click();
    const edited = page.locator('[data-testid="admin-challenge-row"]').filter({ hasText: `${title} (edited)` });
    await expect(edited).toBeVisible();

    await edited.locator('button[title="Delete challenge"]').click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete challenge" }).click();
    await expect(edited).toHaveCount(0);
  });

  test("challenges: a server validation error is readable inside the form", async ({ page }) => {
    await asAdmin(page);
    await page.goto("/admin/challenges");
    await page.getByRole("button", { name: /Add Challenge/ }).first().click();
    await page.getByPlaceholder("e.g. September Sunrise Challenge").fill(`E2E Bad ${RUN}`);
    const dates = page.locator("form input[type=date]");
    await dates.nth(0).fill(isoDate(10));
    await dates.nth(1).fill(isoDate(1)); // end before start
    await page.getByPlaceholder("e.g. Novice").fill("Bad");
    await page.getByPlaceholder("50", { exact: true }).fill("40");
    await page.getByPlaceholder("499", { exact: true }).fill("0");
    await page.getByPlaceholder("2", { exact: true }).fill("2");
    await page.getByPlaceholder("8", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Create Challenge" }).click();
    const formText = page.locator("form");
    await expect(formText).toContainText(/end date/i);
    await expect(formText).not.toContainText(/\b[a-z]+[A-Z]\w*:/);
  });

  test("events: create (external), edit, delete", async ({ page }) => {
    await asAdmin(page);
    await page.goto("/admin/events");
    await page.getByRole("button", { name: /Create Event/ }).first().click();
    const title = `E2E UI Event ${RUN}`;
    await page.getByPlaceholder("Delhi Sunrise 10K").fill(title);
    await page.locator("form input[type=date]").first().fill(isoDate(12));
    await page.getByPlaceholder("Noida").fill("E2E Ground");
    await page.getByPlaceholder("Tell runners about the event...").fill("E2E event description");
    await page.locator("form input[type=checkbox]").first().check();
    await page.getByPlaceholder("Event organizer").fill("E2E Org");
    // missing external link -> readable error
    await page.locator("form button[type=submit]").click();
    await expect(page.locator("form")).toContainText(/External registration (URL|link) is required/i);
    await page.getByPlaceholder("https://example.com/register").fill("https://example.org/e2e-ui-event");
    await page.locator("form button[type=submit]").click();
    const row = page.locator('[data-testid="admin-event-row"]').filter({ hasText: title });
    await expect(row).toBeVisible();

    await row.getByRole("button").first().click();
    await page.getByPlaceholder("Delhi Sunrise 10K").fill(`${title} (edited)`);
    await page.locator("form button[type=submit]").click();
    const edited = page.locator('[data-testid="admin-event-row"]').filter({ hasText: `${title} (edited)` });
    await expect(edited).toBeVisible();

    await edited.getByRole("button").nth(1).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete event" }).click();
    await expect(edited).toHaveCount(0);
  });

  test("gallery: upload (mocked Cloudinary) fills the URL, then edit and delete", async ({ page }) => {
    const uploads = await mockCloudinary(page);
    await asAdmin(page);
    await page.goto("/admin/gallery");
    await page.getByLabel("Or upload a photo").setInputFiles({ name: "g.png", mimeType: "image/png", buffer: PNG_1X1 });
    await expect(page.locator("#imageUrl")).toHaveValue(/res\.cloudinary\.com/);
    expect(uploads).toHaveLength(1);
    const caption = `E2E gallery upload ${RUN}`;
    await page.locator("#caption").fill(caption);
    await page.getByRole("button", { name: "Add Gallery" }).click();
    await expect(page.getByText("Gallery item created successfully.")).toBeVisible();
    const item = page.locator('[data-testid="admin-gallery-item"]').filter({ hasText: caption });
    await expect(item).toBeVisible();

    // invalid URL is explained next to the button
    await page.locator("#imageUrl").fill("ftp://example.org/x.png");
    await page.getByRole("button", { name: "Add Gallery" }).click();
    await expect(page.getByText("Image URL must start with http:// or https://.").first()).toBeVisible();
    await page.locator("#imageUrl").fill("");

    await item.getByRole("button", { name: /Delete/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete photo" }).click();
    await expect(item).toHaveCount(0);
  });

  test("registrations: cancel an unpaid one (dialog) and Refund & Cancel a paid one", async ({ page }) => {
    const seed = loadSeed();
    const unpaid = await registerRunner(seed, "AdmCancel", { category: "paid", pay: false });
    const paid = await registerRunner(seed, "AdmRefund", { category: "paid", pay: true });
    await asAdmin(page);
    await page.goto("/admin/registrations");

    const unpaidRow = page.locator(`[data-testid="admin-registration-row"][data-registration-id="${unpaid.registrationId}"]`);
    await unpaidRow.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel registration" }).click();
    await expect(unpaidRow).toContainText(/Cancelled/i);

    const paidRow = page.locator(`[data-testid="admin-registration-row"][data-registration-id="${paid.registrationId}"]`);
    await paidRow.getByRole("button", { name: "Refund & Cancel" }).click();
    await page.getByPlaceholder("Required for manual/offline refunds").fill(`E2E-REF-${RUN}`);
    await page.getByRole("button", { name: "Refund & Cancel" }).last().click();
    await expect(page.getByText(/refunded and cancelled successfully/)).toBeVisible();
    const mine = await ok<{ id: number; paymentStatus: string; registrationStatus: string }[]>(
      "GET",
      "/api/registrations/me",
      paid.user.token
    );
    const reg = mine.find((r) => r.id === paid.registrationId);
    expect([reg?.paymentStatus, reg?.registrationStatus]).toEqual(["REFUNDED", "CANCELLED"]);
  });

  test("registrations: Refund & Cancel a Razorpay payment (fake gateway, no reference needed)", async ({ page }) => {
    const seed = loadSeed();
    const { user, registrationId } = await registerRunner(seed, "RzRefund", { category: "paid", pay: false });
    const order = await ok<{ razorpayOrderId: string }>("POST", `/api/payments/create-order/${registrationId}`, user.token);
    const paymentId = `pay_fake_e2e_refund_${RUN}`;
    await ok("POST", "/api/payments/verify", user.token, {
      registrationId,
      razorpayOrderId: order.razorpayOrderId,
      razorpayPaymentId: paymentId,
      razorpaySignature: razorpaySignature(order.razorpayOrderId, paymentId),
    });
    await asAdmin(page);
    await page.goto("/admin/registrations");
    const row = page.locator(`[data-testid="admin-registration-row"][data-registration-id="${registrationId}"]`);
    await row.getByRole("button", { name: "Refund & Cancel" }).click();
    await page.getByRole("button", { name: "Refund & Cancel" }).last().click();
    await expect(page.getByText(/refunded and cancelled successfully/)).toBeVisible();
    const payments = await ok<{ status: string; refundReference: string }[]>("GET", "/api/payments/me", user.token);
    expect(payments[0].status).toBe("REFUNDED");
    expect(payments[0].refundReference).toMatch(/^rfnd_fake_/);
  });

  test("payments: record a manual payment", async ({ page }) => {
    const seed = loadSeed();
    const { registrationId, user } = await registerRunner(seed, "Manual", { category: "paid", pay: false });
    await asAdmin(page);
    await page.goto("/admin/payments");
    await page.getByRole("button", { name: /Manual Payment/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("input[type=number]").fill(String(registrationId));
    await dialog.getByPlaceholder("Transaction ID").fill(`UPI-E2E-${RUN}`);
    await dialog.getByRole("button", { name: "Record Payment" }).click();
    await expect(page.getByText(`Manual payment recorded for registration #${registrationId}.`)).toBeVisible();
    const mine = await ok<{ id: number; paymentStatus: string }[]>("GET", "/api/registrations/me", user.token);
    expect(mine.find((r) => r.id === registrationId)?.paymentStatus).toBe("VERIFIED");
  });

  test("users and settings pages load for the admin", async ({ page }) => {
    const seed = loadSeed();
    const runner = await newUser("Listed");
    await asAdmin(page);
    await page.goto("/admin/users");
    await expect(page.locator("main, body").first()).toContainText(/users/i);
    const search = page.getByPlaceholder(/search/i).first();
    if (await search.count()) await search.fill(runner.email);
    await expect(page.getByText(runner.email).first()).toBeVisible();
    await page.goto("/admin/settings");
    await expect(page.getByLabel("Email")).toHaveValue(seed.admin.email);
    const denied = await api("GET", "/api/admin/users", runner.token);
    expect(denied.status).toBe(403);
  });
});
