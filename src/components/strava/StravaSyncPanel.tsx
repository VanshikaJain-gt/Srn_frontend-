"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { formatAppDate } from "@/lib/format";
import type { RegistrationResponse } from "@/services/registration.service";
import { StravaSyncResult, syncCooldownSeconds, syncStrava } from "@/services/strava.service";
import { PoweredByStrava } from "./StravaBrand";

/**
 * "Sync from Strava" for each registration the runner may log runs for (the same choice as
 * the manual "Log a Run" form). Imported runs are PENDING until the SRN team verifies them.
 */
export default function StravaSyncPanel({
  registrations,
  connected,
  initialWaitSeconds = 0,
  onSynced,
}: {
  registrations: RegistrationResponse[];
  connected: boolean;
  /** Remaining per-user cooldown when the page loaded (GET /api/strava/status). */
  initialWaitSeconds?: number;
  onSynced?: (result: StravaSyncResult) => void;
}) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [results, setResults] = useState<Record<number, StravaSyncResult>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const busyRef = useRef(false);
  // The server allows one sync per user per 2 minutes; count the wait down once a second.
  const [waitSeconds, setWaitSeconds] = useState(Math.max(0, Math.ceil(initialWaitSeconds)));

  useEffect(() => {
    if (waitSeconds <= 0) return;
    const timer = setTimeout(() => setWaitSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [waitSeconds]);

  async function handleSync(registrationId: number) {
    if (busyRef.current || waitSeconds > 0) return;
    busyRef.current = true;
    setBusyId(registrationId);
    setErrors((e) => ({ ...e, [registrationId]: "" }));
    try {
      const result = await syncStrava(registrationId);
      setResults((r) => ({ ...r, [registrationId]: result }));
      setWaitSeconds(Math.max(0, Math.ceil(result.nextSyncInSeconds ?? 120)));
      onSynced?.(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Strava sync failed. Please try again.";
      const wait = syncCooldownSeconds(message);
      if (wait !== null) setWaitSeconds(wait);
      setErrors((e) => ({ ...e, [registrationId]: message }));
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  return (
    <section data-testid="strava-sync-panel" className="rounded-[1.5rem] bg-white p-6 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-[Sora] text-xl font-bold">Sync from Strava</h2>
          <p className="mt-1 max-w-[36rem] text-sm text-[#594139]">
            Imports your runs (Run, Trail Run, Virtual Run) since the challenge started. One run per day: the
            longest one that meets the challenge rules. A day you already logged is skipped. Imported runs wait
            for verification by the SRN team. You can sync once every 2 minutes.
          </p>
        </div>
        <PoweredByStrava />
      </div>

      {!connected ? (
        <p className="mt-4 rounded-xl bg-[#fff1ed] px-4 py-3 text-sm text-[#594139]">
          Connect your Strava account first.{" "}
          <Link href="/dashboard/strava" className="font-bold text-[#ab3500] underline">
            Go to Strava settings
          </Link>
        </p>
      ) : registrations.length === 0 ? (
        <p className="mt-4 rounded-xl bg-[#fff1ed] px-4 py-3 text-sm text-[#594139]">
          You need an active, paid (or free) challenge registration to sync runs.
        </p>
      ) : (
        <>
          {waitSeconds > 0 && busyId === null && (
            <p data-testid="strava-sync-wait" role="status" className="mt-4 rounded-xl bg-[#f9f9f8] px-4 py-3 text-sm text-[#594139]">
              You can sync again in <span data-testid="strava-sync-wait-seconds" className="font-bold">{waitSeconds}</span>{" "}
              second{waitSeconds === 1 ? "" : "s"}.
            </p>
          )}
          <ul className="mt-5 space-y-4">
            {registrations.map((registration) => {
              const id = Number(registration.id);
              const result = results[id];
              const error = errors[id];
              return (
                <li
                  key={id}
                  data-testid="strava-sync-registration"
                  data-registration-id={id}
                  className="rounded-2xl border border-[#f0ded8] p-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-bold">{registration.challengeTitle || "Challenge"}</p>
                      <p className="mt-1 text-xs text-[#594139]">
                        Registration #{id}
                        {registration.categoryName ? ` • ${registration.categoryName}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSync(id)}
                      disabled={busyId !== null || waitSeconds > 0}
                      data-testid="strava-sync-button"
                      className="shrink-0 rounded-xl bg-[#FC5200] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#e34a00] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {busyId === id ? "Syncing..." : waitSeconds > 0 ? `Sync again in ${waitSeconds}s` : "Sync from Strava"}
                    </button>
                  </div>

                  {error && (
                    <p role="alert" data-testid="strava-sync-error" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                      {error}
                      {/connect Strava/i.test(error) && (
                        <>
                          {" "}
                          <Link href="/dashboard/strava" className="underline">
                            Reconnect
                          </Link>
                        </>
                      )}
                    </p>
                  )}

                  {result && <SyncSummary result={result} />}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function SyncSummary({ result }: { result: StravaSyncResult }) {
  return (
    <div data-testid="strava-sync-summary" role="status" className="mt-4 space-y-3 text-sm">
      <p
        data-testid="strava-sync-imported"
        className={`rounded-xl px-4 py-3 font-semibold ${
          result.imported > 0 ? "bg-green-50 text-green-700" : "bg-[#f9f9f8] text-[#594139]"
        }`}
      >
        {result.imported === 0
          ? "No new runs to import."
          : `Imported ${result.imported} run${result.imported === 1 ? "" : "s"}. ${
              result.imported === 1 ? "It is" : "They are"
            } now waiting for verification.`}
      </p>

      {result.skipped.length > 0 && (
        <div className="rounded-xl border border-[#f0ded8]">
          <p className="border-b border-[#f0ded8] px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] text-[#594139]">
            Skipped ({result.skipped.length})
          </p>
          <ul className="max-h-64 divide-y divide-[#f0ded8] overflow-y-auto">
            {result.skipped.map((skip) => (
              <li
                key={`${skip.stravaId}-${skip.code}`}
                data-testid="strava-skipped-row"
                data-code={skip.code}
                className="flex flex-col gap-1 px-4 py-2 sm:flex-row sm:items-baseline sm:gap-3"
              >
                <span className="shrink-0 text-xs font-bold text-[#261814]">
                  {skip.date ? formatAppDate(skip.date) : "Unknown date"}
                </span>
                <span className="break-words text-xs text-[#594139]">{skip.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {result.truncated && (
        <p className="text-xs text-[#8d7168]">Strava has more runs than one sync reads. Sync again to continue.</p>
      )}
    </div>
  );
}
