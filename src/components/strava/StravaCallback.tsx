"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApiError, apiClient } from "@/lib/api-client";
import { exchangeStravaCode } from "@/services/strava.service";

/**
 * Strava redirects here (STRAVA_REDIRECT_URI) with ?code&state&scope, or ?error=access_denied.
 * Success / cancel -> back to /dashboard/strava with a toast; any other problem is shown here.
 */
export default function StravaCallback() {
  const router = useRouter();
  const params = useSearchParams();
  // Problems visible from the URL alone are known while rendering; the exchange result comes later.
  const urlError = useMemo(() => {
    const stravaError = params.get("error");
    if (stravaError === "access_denied") return "";
    if (stravaError) return "Strava could not complete the connection. Please try again.";
    if (!params.get("code") || !params.get("state")) {
      return "This page was opened without a Strava response. Please start the connection again.";
    }
    return "";
  }, [params]);
  const [exchangeError, setExchangeError] = useState("");
  const error = urlError || exchangeError;
  const started = useRef(false);

  useEffect(() => {
    if (started.current || urlError) return;
    started.current = true;

    if (params.get("error") === "access_denied") {
      router.replace("/dashboard/strava?strava=cancelled");
      return;
    }

    const sessionEnded = "Your SRN session has ended. Please log in and connect Strava again.";
    const request = apiClient.getToken()
      ? exchangeStravaCode(params.get("code")!, params.get("state")!, params.get("scope"))
      : Promise.reject(new ApiError(sessionEnded, 401));

    request
      .then(() => router.replace("/dashboard/strava?strava=connected"))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          setExchangeError(sessionEnded);
          return;
        }
        setExchangeError(err instanceof Error ? err.message : "Could not connect Strava. Please try again.");
      });
  }, [params, router, urlError]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#fff8f6] px-4 py-10 text-[#261814]">
      <div className="w-full max-w-[28rem] rounded-[1.5rem] bg-white p-8 text-center shadow-sm">
        {error ? (
          <div data-testid="strava-callback-error">
            <h1 className="font-[Sora] text-2xl font-black">Strava not connected</h1>
            <p role="alert" className="mt-3 text-sm leading-6 text-red-700">
              {error}
            </p>
            <Link
              href="/dashboard/strava"
              className="mt-6 inline-flex rounded-xl bg-[#ff5a1f] px-5 py-3 text-sm font-bold text-white hover:bg-[#e84b14]"
            >
              Back to Strava settings
            </Link>
          </div>
        ) : (
          <div data-testid="strava-callback-working">
            <h1 className="font-[Sora] text-2xl font-black">Connecting Strava...</h1>
            <p className="mt-3 text-sm text-[#594139]">Please wait a moment.</p>
          </div>
        )}
      </div>
    </main>
  );
}
