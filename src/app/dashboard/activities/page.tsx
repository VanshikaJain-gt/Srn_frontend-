"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ApiError,
} from "@/lib/api-client";
import {
  formatMaxSize,
  IMAGE_TYPES,
  PROOF_UPLOAD,
  uploadImage,
  validateImage,
} from "@/lib/cloudinary";
import { formatAppDate } from "@/lib/format";
import {
  getMyRegistrations,
  PARTICIPATION_ALLOWED,
  RegistrationResponse,
} from "@/services/registration.service";
import {
  ActivityResponse,
  createManualActivity,
  getActivityStatus,
  getDurationMinutes,
  getMyActivities,
  safeHttpUrl,
} from "@/services/activity.service";
import { getStravaStatus, StravaStatus, stravaActivityUrl } from "@/services/strava.service";
import StravaSyncPanel from "@/components/strava/StravaSyncPanel";
import { StravaBadge, StravaManualEntryBadge, ViewOnStravaLink } from "@/components/strava/StravaBrand";

/** Today's date in the browser's time zone (toISOString would give the UTC date). */
function localToday() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

// Backend rule: only paid or free registrations may submit activities.
function canSubmitFor(registration: RegistrationResponse) {
  return (
    registration.challengeId != null &&
    registration.registrationStatus === "ACTIVE" &&
    PARTICIPATION_ALLOWED.includes(registration.paymentStatus)
  );
}

function statusClass(status?: string | null) {
  switch (status) {
    case "VERIFIED":
      return "bg-green-100 text-green-700";
    case "REJECTED":
      return "bg-red-100 text-red-700";
    default:
      return "bg-amber-100 text-amber-700";
  }
}

type ProofMode = "link" | "screenshot";
type FieldName = "registration" | "activityDate" | "distanceKm" | "durationSec" | "caption" | "proofUrl";

// Backend request field -> form field
const SERVER_FIELDS: Record<string, FieldName> = {
  challengeId: "registration",
  activityDate: "activityDate",
  distanceKm: "distanceKm",
  durationSec: "durationSec",
  caption: "caption",
  proofUrl: "proofUrl",
};

export default function ActivitiesPage() {
  const router = useRouter();

  const [activities, setActivities] = useState<ActivityResponse[]>([]);
  const [registrations, setRegistrations] = useState<RegistrationResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [success, setSuccess] = useState("");
  const [stravaStatus, setStravaStatus] = useState<StravaStatus | null>(null);

  const [registrationId, setRegistrationId] = useState("");
  const [activityDate, setActivityDate] = useState(localToday);
  const [distanceKm, setDistanceKm] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [caption, setCaption] = useState("");

  // Proof: the runner picks ONE kind; only the selected kind is ever sent (T2).
  const [proofMode, setProofMode] = useState<ProofMode>("link");
  const [proofLink, setProofLink] = useState("");
  const [proofImageUrl, setProofImageUrl] = useState("");
  const [proofImageName, setProofImageName] = useState("");
  const [uploading, setUploading] = useState(false);
  // Changing the key resets the file input after a submit or removal.
  const [fileInputKey, setFileInputKey] = useState(0);
  // Every reset bumps this, so an upload that finishes afterwards is ignored.
  const uploadSeq = useRef(0);
  const submitRef = useRef(false);

  const activeChallengeRegistrations = useMemo(
    () => registrations.filter(canSubmitFor),
    [registrations]
  );

  const unpaidChallengeRegistrations = useMemo(
    () =>
      registrations.filter(
        (registration) =>
          registration.challengeId != null &&
          registration.registrationStatus === "ACTIVE" &&
          registration.paymentStatus === "PENDING"
      ),
    [registrations]
  );

  // Runs logged under a registration that was later cancelled no longer count (T9)
  const cancelledRegistrationIds = useMemo(
    () =>
      new Set(
        registrations
          .filter((registration) => registration.registrationStatus === "CANCELLED")
          .map((registration) => Number(registration.id))
      ),
    [registrations]
  );

  async function loadData() {
    try {
      setLoading(true);
      setLoadError("");

      const [activityData, registrationData, strava] = await Promise.all([
        getMyActivities(),
        getMyRegistrations(),
        // Strava is optional: the page works without it
        getStravaStatus().catch(() => null),
      ]);

      setStravaStatus(strava);

      setActivities(activityData);
      setRegistrations(registrationData);

      setRegistrationId((current) => {
        if (current && registrationData.some((r) => String(r.id) === current && canSubmitFor(r))) {
          return current;
        }
        const firstActive = registrationData.find(canSubmitFor);
        return firstActive ? String(firstActive.id) : "";
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }

      setLoadError(
        err instanceof Error ? err.message : "Unable to load activities."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
    // Runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearProofImage() {
    uploadSeq.current += 1;
    setUploading(false);
    setProofImageUrl("");
    setProofImageName("");
    setFileInputKey((key) => key + 1);
  }

  function clearFieldError(field: FieldName) {
    setFieldErrors((errors) => {
      if (!errors[field]) return errors;
      const next = { ...errors };
      delete next[field];
      return next;
    });
  }

  function chooseProofMode(mode: ProofMode) {
    if (submitting || uploading) return;
    setProofMode(mode);
    clearFieldError("proofUrl");
  }

  async function handleProofFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    clearFieldError("proofUrl");
    if (!file || !PROOF_UPLOAD) return;

    const invalid = validateImage(file, PROOF_UPLOAD);
    if (invalid) {
      clearProofImage();
      setFieldErrors((errors) => ({ ...errors, proofUrl: invalid }));
      return;
    }

    const seq = ++uploadSeq.current;
    try {
      setUploading(true);
      const url = await uploadImage(file, PROOF_UPLOAD);
      if (seq !== uploadSeq.current) return; // form was reset meanwhile
      setProofImageUrl(url);
      setProofImageName(file.name);
    } catch (err) {
      if (seq !== uploadSeq.current) return;
      setProofImageUrl("");
      setProofImageName("");
      setFileInputKey((key) => key + 1);
      setFieldErrors((errors) => ({
        ...errors,
        proofUrl: err instanceof Error ? err.message : "Screenshot upload failed.",
      }));
    } finally {
      if (seq === uploadSeq.current) setUploading(false);
    }
  }

  /** Client-side checks; returns per-field messages (empty when the form is fine). */
  function validate(): Partial<Record<FieldName, string>> {
    const errors: Partial<Record<FieldName, string>> = {};
    const distance = Number(distanceKm);
    const minutes = Number(durationMinutes);

    if (!Number(registrationId)) {
      errors.registration = "Please choose the challenge you are logging this run for.";
    }
    if (!activityDate) {
      errors.activityDate = "Please choose the date of your run.";
    } else if (activityDate > localToday()) {
      errors.activityDate = "The run date cannot be in the future.";
    }
    if (!distanceKm || !Number.isFinite(distance) || distance <= 0) {
      errors.distanceKm = "Enter a distance greater than 0 km.";
    } else if (distance > 500) {
      errors.distanceKm = "Distance must be at most 500 km.";
    }
    if (!durationMinutes || !Number.isFinite(minutes) || minutes <= 0) {
      errors.durationSec = "Enter how many minutes the run took.";
    } else if (minutes > 24 * 60) {
      errors.durationSec = "Duration must be at most 24 hours (1440 minutes).";
    }

    if (proofMode === "link") {
      const link = proofLink.trim();
      if (!link) {
        errors.proofUrl = "Proof is required: paste a link to your run.";
      } else if (!safeHttpUrl(link) || link.length > 1000) {
        errors.proofUrl = "The proof link must start with http:// or https://.";
      }
    } else if (!proofImageUrl) {
      errors.proofUrl = "Proof is required: upload a screenshot of your run.";
    }
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitRef.current || submitting || uploading) return;
    setSubmitError("");
    setSuccess("");

    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setSubmitError("Please fix the highlighted fields.");
      return;
    }

    const selectedRegistration = activeChallengeRegistrations.find(
      (registration) => String(registration.id) === registrationId
    );
    if (!selectedRegistration?.challengeId) {
      setFieldErrors({ registration: "Please choose the challenge you are logging this run for." });
      setSubmitError("Please fix the highlighted fields.");
      return;
    }

    // Exactly what the form shows: the selected proof kind only.
    const proofUrl = proofMode === "link" ? proofLink.trim() : proofImageUrl;

    try {
      submitRef.current = true;
      setSubmitting(true);

      await createManualActivity({
        challengeId: Number(selectedRegistration.challengeId),
        activityDate,
        distanceKm: Number(distanceKm),
        durationSec: Math.round(Number(durationMinutes) * 60),
        caption: caption.trim() || null,
        proofUrl,
      });

      setSuccess(
        "Run submitted. It is now waiting for verification by the SRN team."
      );
      setDistanceKm("");
      setDurationMinutes("");
      setCaption("");
      setProofLink("");
      clearProofImage();
      setFieldErrors({});
      await loadData();
    } catch (err) {
      const serverFieldErrors: Partial<Record<FieldName, string>> = {};
      if (err instanceof ApiError) {
        for (const [field, message] of Object.entries(err.fieldErrors)) {
          const target = SERVER_FIELDS[field];
          if (target) serverFieldErrors[target] = message;
        }
      }
      setFieldErrors(serverFieldErrors);
      // Never keep an image across a failed submit: re-attaching is explicit (T2)
      if (proofMode === "screenshot") {
        clearProofImage();
      }
      const message =
        err instanceof Error ? err.message : "Unable to submit your run.";
      setSubmitError(
        proofMode === "screenshot"
          ? `${message} Please attach the screenshot again before resubmitting.`
          : message
      );
    } finally {
      submitRef.current = false;
      setSubmitting(false);
    }
  }

  const busy = submitting || uploading;
  const inputClass = (field: FieldName) =>
    `w-full rounded-xl border px-4 py-3 text-sm outline-none focus:border-[#ab3500] ${
      fieldErrors[field] ? "border-red-400 bg-red-50/40" : "border-[#e1bfb5]"
    }`;

  return (
    <div className="min-h-screen bg-[#fff8f6] px-4 py-6 text-[#261814] sm:px-6 lg:px-10 lg:py-10">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#ab3500]">
            Activities
          </p>
          <h1 className="mt-2 font-[Sora] text-3xl font-black sm:text-4xl">
            My Activities
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[#594139] sm:text-base">
            Log your runs with proof and track their verification status.
          </p>
        </div>

        {loadError && (
          <div role="alert" className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">
            {loadError}
          </div>
        )}

        {stravaStatus?.enabled && (
          <div className="mb-6">
            <StravaSyncPanel
              registrations={activeChallengeRegistrations}
              connected={stravaStatus.connected}
              initialWaitSeconds={stravaStatus.syncAvailableInSeconds ?? 0}
              onSynced={(result) => {
                if (result.imported > 0) loadData();
              }}
            />
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
          <section className="h-fit rounded-[1.5rem] bg-white p-6 shadow-sm sm:p-7">
            <h2 className="font-[Sora] text-xl font-bold">
              Log a Run
            </h2>
            <p className="mt-1 text-sm text-[#594139]">
              Only an active, paid (or free) challenge registration can be used.
            </p>

            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
              <Field label="Challenge Registration" htmlFor="run-registration" error={fieldErrors.registration}>
                <select
                  id="run-registration"
                  value={registrationId}
                  onChange={(event) => {
                    setRegistrationId(event.target.value);
                    clearFieldError("registration");
                  }}
                  className={`${inputClass("registration")} bg-white`}
                  disabled={!activeChallengeRegistrations.length || busy}
                >
                  <option value="">Select registration</option>
                  {activeChallengeRegistrations.map((registration) => (
                    <option key={registration.id} value={registration.id}>
                      #{registration.id} — {registration.challengeTitle || "Challenge"}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Run Date" htmlFor="run-date" error={fieldErrors.activityDate}>
                <input
                  id="run-date"
                  type="date"
                  max={localToday()}
                  value={activityDate}
                  disabled={busy}
                  onChange={(event) => {
                    setActivityDate(event.target.value);
                    clearFieldError("activityDate");
                  }}
                  className={inputClass("activityDate")}
                />
              </Field>

              <Field label="Distance (km)" htmlFor="run-distance" error={fieldErrors.distanceKm}>
                <input
                  id="run-distance"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  max="500"
                  step="0.01"
                  value={distanceKm}
                  disabled={busy}
                  onChange={(event) => {
                    setDistanceKm(event.target.value);
                    clearFieldError("distanceKm");
                  }}
                  placeholder="e.g. 5.25"
                  className={inputClass("distanceKm")}
                />
              </Field>

              <Field label="Duration (minutes)" htmlFor="run-duration" error={fieldErrors.durationSec}>
                <input
                  id="run-duration"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="1440"
                  step="1"
                  value={durationMinutes}
                  disabled={busy}
                  onChange={(event) => {
                    setDurationMinutes(event.target.value);
                    clearFieldError("durationSec");
                  }}
                  placeholder="e.g. 32"
                  className={inputClass("durationSec")}
                />
              </Field>

              <Field label="Caption (optional)" htmlFor="run-caption" error={fieldErrors.caption}>
                <textarea
                  id="run-caption"
                  value={caption}
                  disabled={busy}
                  onChange={(event) => {
                    setCaption(event.target.value);
                    clearFieldError("caption");
                  }}
                  maxLength={1000}
                  rows={3}
                  placeholder="e.g. Morning 5K run at the park"
                  className={`${inputClass("caption")} resize-none`}
                />
              </Field>

              <fieldset className="space-y-3" aria-describedby={fieldErrors.proofUrl ? "proof-error" : undefined}>
                <legend className="mb-2 block text-xs font-bold uppercase tracking-[0.12em] text-[#594139]">
                  Proof (required)
                </legend>

                {PROOF_UPLOAD && (
                  <div role="radiogroup" aria-label="Proof type" className="grid grid-cols-2 gap-2">
                    {(["link", "screenshot"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={proofMode === mode}
                        disabled={busy}
                        onClick={() => chooseProofMode(mode)}
                        className={`rounded-xl border px-3 py-2 text-sm font-bold transition disabled:opacity-60 ${
                          proofMode === mode
                            ? "border-[#ab3500] bg-[#ffe9e3] text-[#ab3500]"
                            : "border-[#e1bfb5] bg-white text-[#594139] hover:bg-[#fff1ed]"
                        }`}
                      >
                        {mode === "link" ? "Paste a link" : "Upload screenshot"}
                      </button>
                    ))}
                  </div>
                )}

                {proofMode === "link" || !PROOF_UPLOAD ? (
                  <div>
                    <input
                      type="url"
                      inputMode="url"
                      value={proofLink}
                      onChange={(event) => {
                        setProofLink(event.target.value);
                        clearFieldError("proofUrl");
                      }}
                      maxLength={1000}
                      disabled={busy}
                      placeholder="https://www.strava.com/activities/..."
                      aria-label="Proof link"
                      aria-invalid={Boolean(fieldErrors.proofUrl)}
                      className={inputClass("proofUrl")}
                    />
                    <p className="mt-2 text-xs text-[#8d7168]">
                      Link to your run on Strava, Garmin or another app.
                    </p>
                  </div>
                ) : (
                  <div>
                    {proofImageUrl ? (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm">
                        <span className="min-w-0 truncate font-semibold text-green-700">
                          ✓ Screenshot uploaded
                          {proofImageName ? `: ${proofImageName}` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={clearProofImage}
                          disabled={busy}
                          className="shrink-0 text-xs font-bold text-[#ab3500] underline disabled:opacity-60"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <input
                        key={fileInputKey}
                        type="file"
                        accept={IMAGE_TYPES.join(",")}
                        onChange={handleProofFile}
                        disabled={busy}
                        aria-label="Proof screenshot"
                        aria-invalid={Boolean(fieldErrors.proofUrl)}
                        className="block w-full cursor-pointer rounded-xl border border-dashed border-[#e1bfb5] px-4 py-3 text-sm text-[#594139] file:mr-3 file:rounded-lg file:border-0 file:bg-[#ffe9e3] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-[#ab3500] disabled:cursor-not-allowed disabled:opacity-60"
                      />
                    )}
                    <p className="mt-2 text-xs text-[#8d7168]" aria-live="polite">
                      {uploading
                        ? "Uploading screenshot..."
                        : `JPG, PNG or WEBP, max ${formatMaxSize(PROOF_UPLOAD)}.`}
                    </p>
                  </div>
                )}

                {fieldErrors.proofUrl && (
                  <p id="proof-error" role="alert" className="text-xs font-semibold text-red-700">
                    {fieldErrors.proofUrl}
                  </p>
                )}
              </fieldset>

              {!activeChallengeRegistrations.length && !loading && (
                <div className="rounded-xl bg-[#fff1ed] px-4 py-3 text-sm text-[#594139]">
                  {unpaidChallengeRegistrations.length > 0 ? (
                    <>
                      Complete the payment for your challenge registration
                      before logging a run.{" "}
                      <Link
                        href="/dashboard/registrations"
                        className="font-bold text-[#ab3500] underline"
                      >
                        Go to My Registrations
                      </Link>
                    </>
                  ) : (
                    <>
                      You need an active challenge registration before
                      logging a run.{" "}
                      <Link
                        href="/challenges"
                        className="font-bold text-[#ab3500] underline"
                      >
                        Browse challenges
                      </Link>
                    </>
                  )}
                </div>
              )}

              {/* Shown right above Submit so it is visible without scrolling */}
              {submitError && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                  {submitError}
                </div>
              )}

              {success && (
                <div role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-semibold text-green-700">
                  {success}
                </div>
              )}

              <button
                type="submit"
                disabled={
                  busy ||
                  loading ||
                  !activeChallengeRegistrations.length
                }
                className="w-full rounded-xl bg-[#ff5a1f] px-4 py-3 font-bold text-white transition hover:bg-[#e84b14] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting
                  ? "Submitting..."
                  : uploading
                    ? "Uploading screenshot..."
                    : "Submit Run"}
              </button>
            </form>
          </section>

          <section className="rounded-[1.5rem] bg-white p-6 shadow-sm sm:p-7">
            <div className="mb-6 flex items-center justify-between gap-4">
              <div>
                <h2 className="font-[Sora] text-xl font-bold">
                  Activity History
                </h2>
                <p className="mt-1 text-sm text-[#594139]">
                  Your logged runs and their verification status.
                </p>
              </div>

              <button
                type="button"
                onClick={loadData}
                className="rounded-xl border border-[#e1bfb5] px-4 py-2 text-sm font-bold text-[#ab3500] hover:bg-[#fff1ed]"
              >
                Refresh
              </button>
            </div>

            {loading ? (
              <div className="py-16 text-center text-sm text-[#594139]">
                Loading activities...
              </div>
            ) : activities.length === 0 ? (
              <div className="rounded-2xl bg-[#fff1ed] px-6 py-12 text-center">
                <div className="text-4xl">🏃</div>
                <h3 className="mt-3 font-bold">No runs yet</h3>
                <p className="mt-1 text-sm text-[#594139]">
                  Log your first run with the form.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activities.map((activity) => {
                  const proof = safeHttpUrl(activity.proofUrl);
                  const stravaUrl =
                    activity.source === "STRAVA" ? stravaActivityUrl(activity.stravaActivityId) : null;
                  const notCounted =
                    activity.registrationId != null &&
                    cancelledRegistrationIds.has(Number(activity.registrationId));

                  return (
                    <div
                      key={activity.id}
                      data-testid="activity-row"
                      className="rounded-2xl border border-[#f0ded8] p-4 transition hover:bg-[#fffaf8]"
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-center gap-4">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#ffe9e3] text-xl">
                            🏃
                          </div>

                          <div className="min-w-0">
                            <p className="font-bold">
                              {activity.challengeTitle || "Challenge Activity"}
                            </p>
                            <p className="mt-1 break-words text-xs text-[#594139]">
                              {formatAppDate(activity.activityDate)}
                              {activity.caption ? ` • ${activity.caption}` : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {activity.source === "STRAVA" && <StravaBadge />}
                          {activity.source === "STRAVA" && activity.stravaManual && <StravaManualEntryBadge />}
                          {notCounted && (
                            <span className="w-fit rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-gray-600">
                              Not counted (registration cancelled)
                            </span>
                          )}
                          <span
                            className={`w-fit rounded-full px-3 py-1 text-xs font-bold ${statusClass(
                              getActivityStatus(activity)
                            )}`}
                          >
                            {getActivityStatus(activity)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <Stat label="Distance" value={`${activity.distanceKm} km`} />
                        <Stat
                          label="Duration"
                          value={`${getDurationMinutes(activity)} min`}
                        />
                        <Stat
                          label="Source"
                          value={activity.source || "MANUAL"}
                        />
                        <Stat label="Activity ID" value={`#${activity.id}`} />
                      </div>

                      {stravaUrl ? (
                        <ViewOnStravaLink href={stravaUrl} className="mt-3" />
                      ) : proof && (
                        <a
                          href={proof}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 inline-flex text-xs font-bold text-[#ab3500] underline"
                        >
                          View proof ↗
                        </a>
                      )}

                      {activity.rejectionReason && (
                        <div className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
                          Rejection reason: {activity.rejectionReason}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="mb-2 block text-xs font-bold uppercase tracking-[0.12em] text-[#594139]"
      >
        {label}
      </label>
      {children}
      {error && (
        <p role="alert" className="mt-1 text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-[#f9f9f8] px-3 py-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
        {label}
      </p>
      <p className="mt-1 truncate text-sm font-bold text-gray-900">{value}</p>
    </div>
  );
}
