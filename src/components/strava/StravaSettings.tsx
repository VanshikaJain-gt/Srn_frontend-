"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ApiError } from "@/lib/api-client";
import { formatAppDateTime } from "@/lib/format";
import { getMyRegistrations, PARTICIPATION_ALLOWED, RegistrationResponse } from "@/services/registration.service";
import { disconnectStrava, getStravaAuthorizeUrl, getStravaStatus, StravaStatus } from "@/services/strava.service";
import { ConnectWithStravaButton, PoweredByStrava } from "./StravaBrand";
import StravaSyncPanel from "./StravaSyncPanel";

/** Toast texts for /dashboard/strava?strava=... (set by /strava/callback). */
const NOTICES: Record<string, { tone: "success" | "info"; text: string }> = {
  connected: { tone: "success", text: "Strava connected. You can now sync your runs." },
  cancelled: { tone: "info", text: "Strava connection cancelled. Nothing was changed." },
};

export function canSyncFor(registration: RegistrationResponse) {
  return (
    registration.challengeId != null &&
    registration.registrationStatus === "ACTIVE" &&
    PARTICIPATION_ALLOWED.includes(registration.paymentStatus)
  );
}

export default function StravaSettings() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { confirm, dialog } = useConfirm();

  // One-time notice from the callback page (?strava=connected|cancelled)
  const [toast, setToast] = useState<{ tone: "success" | "info" | "error"; text: string } | null>(
    () => NOTICES[searchParams.get("strava") ?? ""] ?? null
  );
  const [status, setStatus] = useState<StravaStatus | null>(null);
  const [registrations, setRegistrations] = useState<RegistrationResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((next: { tone: "success" | "info" | "error"; text: string }) => {
    setToast(next);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  // Clean the URL after showing the callback notice, and hide that notice after a while
  useEffect(() => {
    if (!searchParams.get("strava")) return;
    router.replace(pathname);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }, [searchParams, pathname, router]);

  const handleLoadError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to load your Strava connection.");
    },
    [router]
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([getStravaStatus(), getMyRegistrations()])
      .then(([s, regs]) => {
        if (cancelled) return;
        setStatus(s);
        setRegistrations(regs);
      })
      .catch((err) => {
        if (!cancelled) handleLoadError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [handleLoadError]);

  async function reload() {
    try {
      const [s, regs] = await Promise.all([getStravaStatus(), getMyRegistrations()]);
      setError("");
      setStatus(s);
      setRegistrations(regs);
    } catch (err) {
      handleLoadError(err);
    }
  }

  const eligible = useMemo(() => registrations.filter(canSyncFor), [registrations]);

  async function handleConnect() {
    try {
      setConnecting(true);
      const url = await getStravaAuthorizeUrl();
      window.location.assign(url);
    } catch (err) {
      setConnecting(false);
      showToast({ tone: "error", text: err instanceof Error ? err.message : "Could not open Strava." });
    }
  }

  async function handleDisconnect() {
    const ok = await confirm({
      title: "Disconnect Strava?",
      message:
        "SRN will stop reading your Strava runs and delete its access to your Strava account. Runs already imported stay in your activity history.",
      confirmLabel: "Disconnect",
      cancelLabel: "Keep connected",
      tone: "danger",
    });
    if (!ok) return;
    try {
      setDisconnecting(true);
      const result = await disconnectStrava();
      showToast({
        tone: "success",
        text: result.revokedAtStrava
          ? "Strava disconnected."
          : "Strava disconnected in SRN. Strava could not be reached; you can also remove SRN under Settings > My Apps on strava.com.",
      });
      await reload();
    } catch (err) {
      showToast({ tone: "error", text: err instanceof Error ? err.message : "Could not disconnect Strava." });
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#fff8f6] px-4 py-6 text-[#261814] sm:px-6 lg:px-10 lg:py-10">
      {dialog}
      {toast && (
        <div
          role={toast.tone === "error" ? "alert" : "status"}
          data-testid="strava-toast"
          className={`fixed right-4 top-4 z-[90] max-w-[24rem] rounded-2xl px-5 py-4 text-sm font-semibold shadow-lg ${
            toast.tone === "success"
              ? "bg-green-600 text-white"
              : toast.tone === "error"
                ? "bg-red-600 text-white"
                : "bg-[#261814] text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#ab3500]">Strava</p>
          <h1 className="mt-2 font-[Sora] text-3xl font-black sm:text-4xl">Strava Sync</h1>
          <p className="mt-2 max-w-[40rem] text-sm text-[#594139] sm:text-base">
            Connect your Strava account to import your runs instead of logging them by hand. Your Strava
            details (activity names and links) are visible only to you and the SRN team; other runners
            see only your name and totals on the leaderboard.
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">
            {error}
          </div>
        )}

        <section data-testid="strava-status" className="rounded-[1.5rem] bg-white p-6 shadow-sm sm:p-7">
          {loading && !status ? (
            <p className="text-sm text-[#594139]">Loading your Strava connection...</p>
          ) : status && !status.enabled ? (
            <div data-testid="strava-disabled">
              <h2 className="font-[Sora] text-xl font-bold">Strava sync is not available right now</h2>
              <p className="mt-2 text-sm text-[#594139]">
                Please log your runs manually for now; they are verified by the SRN team.
              </p>
              <Link
                href="/dashboard/activities"
                className="mt-4 inline-flex rounded-xl bg-[#ff5a1f] px-5 py-3 text-sm font-bold text-white hover:bg-[#e84b14]"
              >
                Log a Run Manually
              </Link>
            </div>
          ) : status?.connected ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700">Connected</p>
                <p data-testid="strava-athlete-name" className="mt-1 text-lg font-bold">
                  {status.athleteName || "Strava athlete"}
                </p>
                {status.connectedAt && (
                  <p className="mt-1 text-xs text-[#594139]">Connected on {formatAppDateTime(status.connectedAt)}</p>
                )}
                <PoweredByStrava className="mt-3" />
              </div>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnecting}
                data-testid="strava-disconnect"
                className="rounded-xl border border-red-200 px-4 py-2.5 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                {disconnecting ? "Disconnecting..." : "Disconnect"}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-[Sora] text-xl font-bold">Not connected</h2>
                <p className="mt-1 max-w-[30rem] text-sm text-[#594139]">
                  You will be sent to Strava to allow SRN to read your activities, then brought back here.
                </p>
              </div>
              <ConnectWithStravaButton onClick={handleConnect} busy={connecting} />
            </div>
          )}
        </section>

        {status?.enabled && (
          <StravaSyncPanel registrations={eligible} connected={Boolean(status.connected)} />
        )}
      </div>
    </main>
  );
}
