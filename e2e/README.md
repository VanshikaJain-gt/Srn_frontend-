# SRN end-to-end tests (Playwright)

## Full suite (local, seeds its own data)

Needs:

- The backend running against a **test** database (never `sunrisers_db`), with the fake payment
  gateway so no real Razorpay call is made. The fake gateway needs BOTH the Spring profile and the
  flag (see the backend's `qa/README.md`):

  ```bash
  SPRING_PROFILES_ACTIVE=test-fake-payments PAYMENTS_FAKE_GATEWAY=true DB_URL=jdbc:postgresql://localhost:5432/sunrisers_db_audit java -jar target/app-0.0.1-SNAPSHOT.jar
  ```

- For `strava.spec.ts`: the backend also needs the fake Strava client (profile `test-fake-strava`,
  `STRAVA_FAKE_CLIENT=true` and throwaway `STRAVA_*` values; see the backend's `qa/README.md` and
  `docs/STRAVA_INTEGRATION.md`). Without it those tests are skipped. No request reaches strava.com: the
  authorize page is intercepted in the browser.
- The frontend running (`npm run build && npm start`), pointing at that backend.
- Environment for the test runner: `DB_PASSWORD` (to promote the seeded admin in the test DB with
  `psql`), `RAZORPAY_KEY_SECRET` (same value as the backend, to simulate a completed Razorpay
  checkout), optional `BASE_URL` / `API_URL` / `E2E_DB_NAME`.
- Google Chrome installed (or set `E2E_BROWSER_CHANNEL`).

```bash
npm run test:e2e
```

Global setup creates an admin, a challenge with a paid and a free category, a paid, a free and an
external event, and a gallery item, all with unique names per run. Cloudinary uploads and the
Razorpay checkout script are mocked in the browser.

## Live, read-only subset

```bash
BASE_URL=https://srn-frontend-five.vercel.app API_URL=https://srn-backend-bz74.onrender.com npm run test:e2e:live
```

Optional signed-in checks use a dedicated **test** account:
`E2E_LIVE_RUNNER_EMAIL`, `E2E_LIVE_RUNNER_PASSWORD`, `E2E_LIVE_ADMIN_EMAIL`, `E2E_LIVE_ADMIN_PASSWORD`.
The runner check logs one run captioned "Automated live check - please reject".
