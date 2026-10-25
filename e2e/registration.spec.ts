import { expect, Page, test } from "@playwright/test";

import { api, loadSeed, newUser, ok, razorpaySignature, RUN, signIn } from "./support/api";

/** Replaces Razorpay checkout.js with a stub that records what the app opened. */
async function stubRazorpay(page: Page) {
  await page.route("https://checkout.razorpay.com/v1/checkout.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
        window.__rzpOpened = 0;
        window.Razorpay = function (options) {
          window.__rzpOptions = options;
          this.open = function () { window.__rzpOpened += 1; };
          this.on = function (event, handler) { window.__rzpFailure = handler; };
        };`,
    })
  );
}

function card(page: Page, registrationId: number) {
  return page.locator(`[data-testid="registration-card"][data-registration-id="${registrationId}"]`);
}

test.describe("registration and payment", () => {
  test("free challenge registration from the challenge page", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("FreeReg");
    await signIn(page, user);
    await page.goto(`/challenges/${seed.challenge.id}`);
    await page.getByRole("button", { name: /Free 5K/ }).first().click();
    await page.getByRole("button", { name: /Register Now/ }).click();
    await expect(page.getByRole("button", { name: /Registered/ })).toBeVisible();

    const mine = await ok<{ challengeId: number; paymentStatus: string }[]>("GET", "/api/registrations/me", user.token);
    expect(mine.some((r) => r.challengeId === seed.challenge.id && r.paymentStatus === "NOT_REQUIRED")).toBe(true);

    // duplicate registration is refused with a readable message
    const again = await api<{ message: string }>("POST", "/api/registrations", user.token, {
      challengeId: seed.challenge.id,
      categoryId: seed.challenge.freeCategoryId,
    });
    expect(again.status).toBe(400);
    expect(again.body.message).toBe("You are already registered for this challenge");
  });

  test("duplicate registration from the page shows the message", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("DupReg");
    await ok("POST", "/api/registrations", user.token, {
      challengeId: seed.challenge.id,
      categoryId: seed.challenge.freeCategoryId,
    });
    await signIn(page, user);
    await page.goto(`/challenges/${seed.challenge.id}`);
    await expect(page.getByText(/You are registered/)).toBeVisible();
  });

  test("cancel and re-register a free registration; confirm dialog can be dismissed", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("CancelFree");
    const reg = await ok<{ id: number }>("POST", "/api/registrations", user.token, {
      challengeId: seed.challenge.id,
      categoryId: seed.challenge.freeCategoryId,
    });
    await signIn(page, user);
    await page.goto("/dashboard/registrations");

    // dialog: keep it
    await card(page, reg.id).getByRole("button", { name: "Cancel", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Cancel your registration");
    await dialog.getByRole("button", { name: "Keep it" }).click();
    await expect(dialog).toBeHidden();
    await expect(card(page, reg.id)).not.toContainText("Cancelled");

    // dialog: confirm
    await card(page, reg.id).getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel registration" }).click();
    await expect(card(page, reg.id)).toContainText("Cancelled");

    const again = await api("POST", "/api/registrations", user.token, {
      challengeId: seed.challenge.id,
      categoryId: seed.challenge.freeCategoryId,
    });
    expect(again.status).toBe(201);
  });

  test("unpaid paid registration can be cancelled; a paid one has no self-cancel", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("PaidNoCancel");
    const unpaid = await ok<{ id: number }>("POST", "/api/registrations", user.token, { eventId: seed.paidEvent.id });
    const paid = await ok<{ id: number }>("POST", "/api/registrations", user.token, {
      challengeId: seed.challenge.id,
      categoryId: seed.challenge.paidCategoryId,
    });
    await ok("POST", "/api/admin/payments/manual", seed.admin.token, {
      registrationId: paid.id,
      mode: "UPI",
      txnReference: `E2E-${RUN}-nocancel`,
    });
    await signIn(page, user);
    await page.goto("/dashboard/registrations");
    await expect(card(page, unpaid.id).getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
    await expect(card(page, paid.id).getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
    const selfCancel = await api<{ message: string }>("PUT", `/api/registrations/${paid.id}/cancel`, user.token);
    expect(selfCancel.status).toBe(400);
  });

  test("event registration (free) from the event page", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("EventReg");
    await signIn(page, user);
    await page.goto(`/events/${seed.freeEvent.id}`);
    await page.getByRole("button", { name: /Register Now/ }).click();
    const mine = async () =>
      (await ok<{ eventId: number }[]>("GET", "/api/registrations/me", user.token)).some(
        (r) => r.eventId === seed.freeEvent.id
      );
    await expect.poll(mine, { timeout: 15_000 }).toBe(true);
  });

  test("double-click Pay Now creates one order, opens checkout once, and a completed checkout marks it Paid (T1)", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("PayNow");
    const reg = await ok<{ id: number }>("POST", "/api/registrations", user.token, {
      challengeId: seed.challenge.id,
      categoryId: seed.challenge.paidCategoryId,
    });
    await stubRazorpay(page);
    const orderCalls: number[] = [];
    page.on("response", (response) => {
      if (response.url().includes(`/api/payments/create-order/${reg.id}`)) orderCalls.push(response.status());
    });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await signIn(page, user);
    await page.goto("/dashboard/registrations");
    const payNow = card(page, reg.id).getByRole("button", { name: /Pay Now/ });
    await payNow.dblclick();
    // the button is now locked ("Processing...") while checkout is open
    await expect(card(page, reg.id).getByRole("button", { name: /Processing/ })).toBeDisabled();

    await expect.poll(() => page.evaluate(() => (window as unknown as { __rzpOpened?: number }).__rzpOpened ?? 0)).toBe(1);
    expect(orderCalls).toEqual([200]);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);

    // finish the checkout like Razorpay would (signature with the local test secret)
    const orderId = await page.evaluate(() => (window as unknown as { __rzpOptions: { order_id: string } }).__rzpOptions.order_id);
    const paymentId = `pay_fake_e2e_${RUN}`;
    const signature = razorpaySignature(orderId, paymentId);
    await page.evaluate(
      ([order, payment, sig]) =>
        (window as unknown as { __rzpOptions: { handler: (r: object) => void } }).__rzpOptions.handler({
          razorpay_order_id: order,
          razorpay_payment_id: payment,
          razorpay_signature: sig,
        }),
      [orderId, paymentId, signature]
    );
    await expect(page.getByText(/Payment successful/i)).toBeVisible();
    await expect(card(page, reg.id)).toContainText("Paid");
    expect(pageErrors).toEqual([]);
  });

  test("registration time is shown in India time (G9)", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("Time");
    const reg = await ok<{ id: number; registeredAt: string }>("POST", "/api/registrations", user.token, {
      eventId: seed.freeEvent.id,
    });
    // backend returns India wall-clock time without an offset, even when the server runs in UTC
    const istNow = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 16);
    const diffMinutes = Math.abs(new Date(`${reg.registeredAt.slice(0, 16)}Z`).getTime() - new Date(`${istNow}Z`).getTime()) / 60000;
    expect(diffMinutes).toBeLessThan(3);
    const expected = new Date().toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
    await signIn(page, user);
    await page.goto("/dashboard/registrations");
    await expect(card(page, reg.id)).toContainText(expected);
  });

  test("closing the checkout lets the runner pay again with the same order", async ({ page }) => {
    const seed = loadSeed();
    const user = await newUser("PayAgain");
    const reg = await ok<{ id: number }>("POST", "/api/registrations", user.token, { eventId: seed.paidEvent.id });
    await stubRazorpay(page);
    await signIn(page, user);
    await page.goto("/dashboard/registrations");
    await card(page, reg.id).getByRole("button", { name: /Pay Now/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __rzpOpened?: number }).__rzpOpened ?? 0)).toBe(1);
    const firstOrder = await page.evaluate(() => (window as unknown as { __rzpOptions: { order_id: string } }).__rzpOptions.order_id);
    await page.evaluate(() =>
      (window as unknown as { __rzpOptions: { modal: { ondismiss: () => void } } }).__rzpOptions.modal.ondismiss()
    );
    await expect(page.getByText(/Payment window closed/)).toBeVisible();
    await card(page, reg.id).getByRole("button", { name: /Pay Now/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __rzpOpened?: number }).__rzpOpened ?? 0)).toBe(2);
    const secondOrder = await page.evaluate(() => (window as unknown as { __rzpOptions: { order_id: string } }).__rzpOptions.order_id);
    expect(secondOrder).toBe(firstOrder);
  });
});
