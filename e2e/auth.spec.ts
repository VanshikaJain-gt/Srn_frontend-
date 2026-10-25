import { expect, test } from "@playwright/test";

import { api, login, mockCloudinary, newUser, PNG_1X1, RUN, signIn, TEST_PASSWORD } from "./support/api";

test.describe("auth, profile and settings", () => {
  test("register via the form, then land in the dashboard", async ({ page }) => {
    const email = `e2e_ui_register_${RUN}@example.test`;
    await page.goto("/register");
    await page.locator("#full_name").fill(`E2E UI ${RUN}`);
    await page.locator("#email").fill(email);
    await page.locator("#phone").fill("+919876543210");
    await page.locator("#password").fill(TEST_PASSWORD);
    await page.locator("#confirm_password").fill(TEST_PASSWORD);
    await page.locator("#terms").check();
    await page.getByRole("button", { name: /create/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Logout" }).first()).toBeVisible();
  });

  test("register validation: mismatching passwords and duplicate email are explained", async ({ page }) => {
    const existing = await newUser("Dup");
    await page.goto("/register");
    await page.locator("#full_name").fill("E2E Dup");
    await page.locator("#email").fill(existing.email);
    await page.locator("#phone").fill("+919876543210");
    await page.locator("#password").fill(TEST_PASSWORD);
    await page.locator("#confirm_password").fill(`${TEST_PASSWORD}x`);
    await page.locator("#terms").check();
    await page.getByRole("button", { name: /create/i }).click();
    const formAlert = page.locator("form [role=alert]");
    await expect(formAlert).toContainText("Passwords do not match");

    await page.locator("#confirm_password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: /create/i }).click();
    await expect(formAlert).toContainText(/already|registered|exists/i);
    await expect(formAlert).not.toContainText(/[a-z]+[A-Z]\w*:/); // no raw "field: message"
  });

  test("login: wrong password shows a message; right password works; logout ends the session", async ({ page }) => {
    const user = await newUser("Login");
    await page.goto("/login");
    await page.locator("#email").fill(user.email);
    await page.locator("#password").fill("wrong-password-1");
    await page.locator("button[type=submit]").click();
    await expect(page.getByText(/invalid email or password/i)).toBeVisible();

    await page.locator("#password").fill(user.password);
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });

    await page.getByRole("button", { name: "Logout" }).first().click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard/activities");
    await expect(page).toHaveURL(/\/login/);
  });

  test("profile save updates the sidebar name immediately (T4)", async ({ page }) => {
    const user = await newUser("Profile");
    await signIn(page, user);
    await page.goto("/dashboard/profile");
    const sidebar = page.locator("aside");
    await expect(sidebar).toContainText(user.name);

    await page.getByRole("button", { name: "Edit Profile" }).click();
    const newName = `E2E Renamed ${RUN}`;
    await page.getByLabel(/full name/i).fill(newName);
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByRole("status")).toContainText("Profile updated successfully");
    await expect(sidebar).toContainText(newName);

    const me = await api<{ name: string }>("GET", "/api/users/me", user.token);
    expect(me.body.name).toBe(newName);
  });

  test("profile: an invalid photo URL is explained next to Save and nothing is sent (T4)", async ({ page }) => {
    const user = await newUser("ProfileBad");
    await signIn(page, user);
    await page.goto("/dashboard/profile");
    await page.getByRole("button", { name: "Edit Profile" }).click();
    let sent = 0;
    page.on("request", (request) => {
      if (request.method() === "PUT" && request.url().endsWith("/api/users/me")) sent += 1;
    });
    await page.getByLabel(/profile photo url/i).fill("javascript:alert(1)");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Not saved. Please fix the highlighted fields.")).toBeVisible();
    await expect(page.getByText(/must start with http/i)).toBeVisible();
    expect(sent).toBe(0);
  });

  test("profile photo upload (mocked Cloudinary) is saved and shown in the sidebar (G10)", async ({ page }) => {
    const user = await newUser("Photo");
    const uploads = await mockCloudinary(page);
    await signIn(page, user);
    await page.goto("/dashboard/profile");
    await page.getByRole("button", { name: "Edit Profile" }).click();
    await page.getByLabel("Upload a profile photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG_1X1 });
    await expect(page.getByLabel(/profile photo url/i)).toHaveValue(uploads[0]);
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByRole("status")).toContainText("Profile updated successfully");
    await expect(page.locator("aside img")).toHaveAttribute("src", uploads[0]);
    const me = await api<{ profilePhotoUrl: string }>("GET", "/api/users/me", user.token);
    expect(me.body.profilePhotoUrl).toBe(uploads[0]);
  });

  test("password change: wrong current password keeps the session; right one works", async ({ page }) => {
    const user = await newUser("Password");
    await signIn(page, user);
    await page.goto("/dashboard/settings");
    const newPassword = `${TEST_PASSWORD}-new`;
    await page.getByLabel("Current Password").fill("not-my-password");
    await page.getByLabel("New Password", { exact: true }).fill(newPassword);
    await page.getByLabel("Confirm New Password").fill(newPassword);
    await page.getByRole("button", { name: "Change Password" }).click();
    await expect(page.getByText("Current password is incorrect.")).toBeVisible();

    // still signed in
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator("aside")).toContainText(user.name);

    await page.goto("/dashboard/settings");
    await page.getByLabel("Current Password").fill(user.password);
    await page.getByLabel("New Password", { exact: true }).fill(newPassword);
    await page.getByLabel("Confirm New Password").fill(newPassword);
    await page.getByRole("button", { name: "Change Password" }).click();
    await expect(page.getByText(/password has been changed/i)).toBeVisible();
    expect(await login(user.email, newPassword)).toBeTruthy();
  });

  test("a runner is kept out of /admin", async ({ page }) => {
    const user = await newUser("NotAdmin");
    await signIn(page, user);
    await page.goto("/admin/challenges");
    await expect(page).not.toHaveURL(/\/admin\/challenges/, { timeout: 15_000 });
    const status = await api("GET", "/api/admin/challenges", user.token);
    expect([403, 404, 405]).toContain(status.status);
  });
});
