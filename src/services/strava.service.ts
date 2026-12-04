import { apiClient } from "@/lib/api-client";

/** GET /api/strava/status. enabled=false when the server has no Strava configuration. */
export interface StravaStatus {
  enabled: boolean;
  connected: boolean;
  athleteName: string | null;
  scopes: string[];
  connectedAt: string | null;
}

export interface StravaImportedRun {
  stravaId: string;
  date: string;
  activityId: number;
  distanceKm: number;
}

export type StravaSkipCode =
  | "NOT_A_RUN"
  | "OUTSIDE_CHALLENGE_DATES"
  | "FUTURE_DATE"
  | "ALREADY_IMPORTED"
  | "NOT_LONGEST_ON_DATE"
  | "RUN_EXISTS_ON_DATE"
  | "INVALID";

export interface StravaSkippedRun {
  stravaId: string;
  date: string | null;
  code: StravaSkipCode;
  reason: string;
}

/** POST /api/strava/sync?registrationId=... */
export interface StravaSyncResult {
  registrationId: number;
  imported: number;
  importedRuns: StravaImportedRun[];
  skipped: StravaSkippedRun[];
  truncated: boolean;
}

export interface StravaDisconnectResult {
  disconnected: boolean;
  revokedAtStrava: boolean;
}

export function getStravaStatus(): Promise<StravaStatus> {
  return apiClient.get<StravaStatus>("/api/strava/status");
}

/** Strava authorize URL with a signed, short-lived state for the signed-in user. */
export async function getStravaAuthorizeUrl(): Promise<string> {
  const response = await apiClient.get<{ url: string }>("/api/strava/authorize-url");
  return response.url;
}

export function exchangeStravaCode(code: string, state: string, scope?: string | null): Promise<StravaStatus> {
  return apiClient.post<StravaStatus>("/api/strava/exchange", { code, state, scope: scope || null });
}

export function disconnectStrava(): Promise<StravaDisconnectResult> {
  return apiClient.delete<StravaDisconnectResult>("/api/strava/connection");
}

export function syncStrava(registrationId: number): Promise<StravaSyncResult> {
  return apiClient.post<StravaSyncResult>(`/api/strava/sync?registrationId=${encodeURIComponent(registrationId)}`);
}

/** Only Strava's own activity pages are linked as "View on Strava". */
export function stravaActivityUrl(stravaActivityId?: string | null): string | null {
  return stravaActivityId && /^\d+$/.test(stravaActivityId)
    ? `https://www.strava.com/activities/${stravaActivityId}`
    : null;
}
