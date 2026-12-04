"use client";

import { useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  ActivityResponse,
  getActivityStatus,
  getAdminActivities,
  getDurationMinutes,
  rejectActivity,
  safeHttpUrl,
  verifyActivity,
} from "@/services/activity.service";
import { ApiError } from "@/lib/api-client";
import { formatAppDate } from "@/lib/format";
import { StravaBadge, StravaManualEntryBadge } from "@/components/strava/StravaBrand";
import { stravaActivityUrl } from "@/services/strava.service";

function formatDate(value?: string | null) {
  return formatAppDate(value, "-");
}

export default function AdminActivitiesPage() {
  const { askReason, dialog } = useConfirm();
  const [activities, setActivities] = useState<ActivityResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("ALL");
  // Server paging: newest submissions first, more on demand
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  function verifiedParam(value: string) {
    if (value === "VERIFIED") return true;
    if (value === "PENDING" || value === "REJECTED") return false;
    return undefined;
  }

  async function loadActivities(statusFilter = filter) {
    try {
      setLoading(true);
      setError("");
      const data = await getAdminActivities(0, verifiedParam(statusFilter));
      setActivities(data.content ?? []);
      setPage(0);
      setTotalPages(data.totalPages ?? 0);
      setTotalElements(data.totalElements ?? 0);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Admin session expired. Please login again.");
      } else if (err instanceof ApiError && err.status === 403) {
        setError("You do not have permission to access activity moderation.");
      } else {
        setError(
          err instanceof Error ? err.message : "Unable to load activities."
        );
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadActivities();
    // Runs once on mount; filter changes reload explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadMore() {
    if (loadingMore) return;
    try {
      setLoadingMore(true);
      setError("");
      const next = await getAdminActivities(page + 1, verifiedParam(filter));
      setActivities((current) => {
        const seen = new Set(current.map((activity) => activity.id));
        return [...current, ...(next.content ?? []).filter((activity) => !seen.has(activity.id))];
      });
      setPage(page + 1);
      setTotalPages(next.totalPages ?? 0);
      setTotalElements(next.totalElements ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load more activities.");
    } finally {
      setLoadingMore(false);
    }
  }

  function changeFilter(value: string) {
    setFilter(value);
    loadActivities(value);
  }

  function replaceActivity(updated: ActivityResponse) {
    setActivities((current) => current.map((activity) => (activity.id === updated.id ? updated : activity)));
  }

  const filteredActivities = useMemo(() => {
    if (filter === "ALL") return activities;
    return activities.filter((activity) => getActivityStatus(activity) === filter);
  }, [activities, filter]);

  async function handleVerify(id: number) {
    try {
      setWorkingId(id);
      setError("");
      replaceActivity(await verifyActivity(id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to verify activity."
      );
    } finally {
      setWorkingId(null);
    }
  }

  async function handleReject(id: number) {
    const reason = await askReason({
      title: "Reject this activity?",
      message: "The runner will see this reason on their My Activities page.",
      reasonLabel: "Reason",
      reasonPlaceholder: "e.g. Proof does not show the distance",
      confirmLabel: "Reject activity",
    });
    if (reason === null) return;

    try {
      setWorkingId(id);
      setError("");
      const trimmedReason = reason.trim();

      if (!trimmedReason) {
        setError("Rejection reason is required.");
        return;
      }

      replaceActivity(await rejectActivity(id, { reason: trimmedReason }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to reject activity."
      );
    } finally {
      setWorkingId(null);
    }
  }

  return (
    <div>
      {dialog}
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-orange-600">
            Management
          </p>
          <h1 className="mt-2 text-3xl font-black text-gray-950">
            Activities
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            Review manual activities submitted by runners.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadActivities()}
          className="rounded-xl border border-orange-200 bg-white px-4 py-2.5 text-sm font-bold text-orange-700 hover:bg-orange-50"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-2">
        {["ALL", "PENDING", "VERIFIED", "REJECTED"].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => changeFilter(value)}
            className={`rounded-full px-4 py-2 text-xs font-bold transition ${
              filter === value
                ? "bg-orange-600 text-white"
                : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-orange-50"
            }`}
          >
            {value}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        {loading ? (
          <div className="px-6 py-16 text-center text-sm text-gray-500">
            Loading activities...
          </div>
        ) : filteredActivities.length === 0 ? (
          <div className="px-6 py-16 text-center text-sm text-gray-500">
            No activities found.
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredActivities.map((activity) => {
              const isWorking = workingId === activity.id;
              const status = getActivityStatus(activity);

              return (
                <div
                  key={activity.id}
                  data-testid="admin-activity"
                  data-activity-id={activity.id}
                  className="p-5 sm:p-6"
                >
                  <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
                    <div className="flex min-w-0 items-start gap-4">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xl">
                        🏃
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-bold text-gray-950">
                            {activity.challengeTitle || "Challenge Activity"}
                          </h2>
                          <span
                            className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                              status === "VERIFIED"
                                ? "bg-green-100 text-green-700"
                                : status === "REJECTED"
                                  ? "bg-red-100 text-red-700"
                                  : "bg-amber-100 text-amber-700"
                            }`}
                          >
                            {status}
                          </span>
                          {activity.source === "STRAVA" && <StravaBadge />}
                          {activity.source === "STRAVA" && activity.stravaManual && <StravaManualEntryBadge />}
                        </div>

                        <p className="mt-1 text-sm text-gray-500">
                          Activity #{activity.id}
                          {" • "}
                          {activity.userName || `User #${activity.userId}`}
                          {" • "}
                          {formatDate(activity.activityDate)}
                        </p>

                        <div className="mt-3 flex flex-wrap gap-2 text-xs">
                          <Info
                            label="Distance"
                            value={`${activity.distanceKm} KM`}
                          />
                          <Info
                            label="Duration"
                            value={
                              `${getDurationMinutes(activity)} min`
                            }
                          />
                          <Info
                            label="Caption"
                            value={activity.caption || "-"}
                          />
                          <Info
                            label="Source"
                            value={activity.source || "MANUAL"}
                          />
                          {activity.source === "STRAVA" && stravaActivityUrl(activity.stravaActivityId) ? (
                            <a
                              href={stravaActivityUrl(activity.stravaActivityId)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid="strava-view-link"
                              className="rounded-lg bg-[#fff0e8] px-3 py-2 font-bold text-[#FC5200] underline"
                            >
                              View on Strava
                            </a>
                          ) : (
                            <ProofLink url={activity.proofUrl} />
                          )}
                        </div>
                      </div>
                    </div>

                    {status === "PENDING" && (
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={() => handleReject(activity.id)}
                          className="rounded-xl border border-red-200 px-4 py-2.5 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          {isWorking ? "Working..." : "Reject"}
                        </button>

                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={() => handleVerify(activity.id)}
                          className="rounded-xl bg-green-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-50"
                        >
                          {isWorking ? "Working..." : "Verify"}
                        </button>
                      </div>
                    )}
                  </div>

                  {activity.rejectionReason && (
                    <div className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
                      Rejection reason: {activity.rejectionReason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {!loading && totalElements > 0 && (
        <div className="mt-5 flex flex-col items-center gap-3 text-sm text-gray-500">
          <p>
            Showing {activities.length} of {totalElements} activities (newest submissions first)
          </p>
          {page + 1 < totalPages && (
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="rounded-xl border border-orange-200 bg-white px-5 py-2.5 text-sm font-bold text-orange-700 hover:bg-orange-50 disabled:opacity-50"
            >
              {loadingMore ? "Loading..." : "Load more"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Opens the runner's proof in a new tab; only http(s) URLs are rendered as links. */
function ProofLink({ url }: { url?: string | null }) {
  const href = safeHttpUrl(url);

  if (!href) {
    return (
      <span className="rounded-lg bg-gray-50 px-3 py-2 font-bold text-gray-400">
        No proof
      </span>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="rounded-lg bg-orange-50 px-3 py-2 font-bold text-orange-700 underline hover:bg-orange-100"
    >
      View Proof ↗
    </a>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <span className="rounded-lg bg-gray-50 px-3 py-2">
      <span className="text-gray-400">{label}: </span>
      <span className="font-bold text-gray-700">{value}</span>
    </span>
  );
}
