import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

export const API_URL = process.env.API_URL || "http://localhost:1121";
export const TOKEN_KEY = "sunrisers_token";
const SEED_FILE = path.join(__dirname, "..", ".results", "seed.json");

export interface ApiResult<T = unknown> {
  status: number;
  body: T;
}

export async function api<T = unknown>(
  method: string,
  endpoint: string,
  token?: string | null,
  body?: unknown
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  return { status: response.status, body: parsed as T };
}

/** Like api() but throws unless the status is 2xx. */
export async function ok<T = unknown>(method: string, endpoint: string, token?: string | null, body?: unknown): Promise<T> {
  const result = await api<T>(method, endpoint, token, body);
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`${method} ${endpoint} -> ${result.status} ${JSON.stringify(result.body).slice(0, 300)}`);
  }
  return result.body;
}

export const RUN = `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
/** Password for users this suite creates (local test data only). */
export const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD || `E2e-${RUN}-Pw9`;

export interface TestUser {
  id: number;
  name: string;
  email: string;
  password: string;
  token: string;
}

let counter = 0;
export async function newUser(tag: string): Promise<TestUser> {
  counter += 1;
  const name = `E2E ${tag} ${RUN}`;
  const email = `e2e_${tag.toLowerCase().replace(/\W+/g, "_")}_${RUN}_${counter}@example.test`;
  const body = await ok<{ token: string; user: { id: number } }>("POST", "/api/auth/register", null, {
    name,
    email,
    password: TEST_PASSWORD,
  });
  return { id: body.user.id, name, email, password: TEST_PASSWORD, token: body.token };
}

/** Local test DB only: promote a user to ADMIN (needs psql + DB_PASSWORD). */
export function promoteToAdmin(userId: number) {
  const db = process.env.E2E_DB_NAME || "sunrisers_db_audit";
  if (db === "sunrisers_db") throw new Error("Refusing to touch sunrisers_db");
  execFileSync(
    "psql",
    ["-h", "localhost", "-U", "postgres", "-d", db, "-tAc", `UPDATE users SET role='ADMIN' WHERE id=${Number(userId)}`],
    { env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD }, stdio: "pipe" }
  );
}

export async function login(email: string, password: string): Promise<string> {
  const body = await ok<{ token: string }>("POST", "/api/auth/login", null, { email, password });
  return body.token;
}

/** Open the app already signed in (token in localStorage before any page script runs). */
export async function signIn(page: Page, user: { token: string }) {
  await page.addInitScript(
    ([key, token]) => {
      if (!sessionStorage.getItem("e2e-signed-in")) {
        localStorage.setItem(key, token);
        sessionStorage.setItem("e2e-signed-in", "1");
      }
    },
    [TOKEN_KEY, user.token]
  );
}

/** Razorpay checkout signature, computed like Razorpay does (local test secret only). */
export function razorpaySignature(orderId: string, paymentId: string) {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) throw new Error("RAZORPAY_KEY_SECRET is needed to simulate a Razorpay checkout");
  return createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
}

export function isoDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// ---- seed data shared between global setup and the specs
export interface Seed {
  run: string;
  admin: TestUser;
  challenge: { id: number; title: string; paidCategoryId: number; freeCategoryId: number };
  paidEvent: { id: number; title: string };
  freeEvent: { id: number; title: string };
  externalEvent: { id: number; title: string; url: string };
  galleryEvent: { id: number; title: string };
  galleryItemId: number;
}

export function saveSeed(seed: Seed) {
  mkdirSync(path.dirname(SEED_FILE), { recursive: true });
  writeFileSync(SEED_FILE, JSON.stringify(seed, null, 1));
}

export function loadSeed(): Seed {
  return JSON.parse(readFileSync(SEED_FILE, "utf-8")) as Seed;
}

/** Register a runner for the seeded challenge; paid categories get a manual (admin) payment. */
export async function registerRunner(
  seed: Seed,
  tag: string,
  options: { category?: "paid" | "free"; pay?: boolean } = {}
) {
  const user = await newUser(tag);
  const category = options.category ?? "free";
  const registration = await ok<{ id: number }>("POST", "/api/registrations", user.token, {
    challengeId: seed.challenge.id,
    categoryId: category === "paid" ? seed.challenge.paidCategoryId : seed.challenge.freeCategoryId,
  });
  if (category === "paid" && options.pay !== false) {
    await ok("POST", "/api/admin/payments/manual", seed.admin.token, {
      registrationId: registration.id,
      mode: "UPI",
      txnReference: `E2E-${RUN}-${registration.id}`,
    });
  }
  return { user, registrationId: registration.id };
}

export async function logRun(
  user: TestUser,
  challengeId: number,
  dateOffset: number,
  km = 5,
  minutes = 30,
  proofUrl = "https://www.strava.com/activities/123456789"
) {
  return ok<{ id: number }>("POST", "/api/activities", user.token, {
    challengeId,
    activityDate: isoDate(dateOffset),
    distanceKm: km,
    durationSec: minutes * 60,
    caption: "E2E run",
    proofUrl,
  });
}

/** Tiny valid PNG (1x1) for upload tests. */
export const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64"
);

/** Mocks Cloudinary uploads in the browser; returns the URLs it handed out. */
export async function mockCloudinary(page: Page) {
  const uploaded: string[] = [];
  await page.route("https://api.cloudinary.com/**", async (route) => {
    const url = `https://res.cloudinary.com/kersuyxx/image/upload/v1/e2e/${RUN}_${uploaded.length + 1}.png`;
    uploaded.push(url);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ secure_url: url }) });
  });
  return uploaded;
}

/** True when the page has no horizontal scroll at the current viewport. */
export async function hasNoHorizontalScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}
