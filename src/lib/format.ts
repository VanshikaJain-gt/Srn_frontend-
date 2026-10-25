/**
 * Fee shown to people. A fee of 0 (or no fee) is a free registration, so it is
 * always shown as "Free", never as "₹0".
 */
export function formatFee(
  value?: number | string | null,
  options: { decimals?: boolean } = {}
): string {
  const amount = Number(value);

  if (value == null || value === "" || !Number.isFinite(amount) || amount === 0) {
    return "Free";
  }

  return `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: options.decimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * All dates and times are shown in India time. The backend stores and returns
 * timestamps (registeredAt, verifiedAt, ...) as India wall-clock time without an
 * offset, and plain dates (activityDate, startDate) as "YYYY-MM-DD".
 */
export const APP_TIME_ZONE = "Asia/Kolkata";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

/** Backend timestamp -> Date. A value without an offset is India time (+05:30). */
export function parseAppDateTime(value?: string | null): Date | null {
  if (!value) return null;
  const text = value.trim();
  const iso = DATE_ONLY.test(text)
    ? `${text}T00:00:00+05:30`
    : HAS_OFFSET.test(text)
      ? text
      : `${text}+05:30`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "YYYY-MM-DD" -> local Date at midnight (no time-zone shift); other values via parseAppDateTime. */
export function parseDateOnly(value?: string | null): Date | null {
  if (!value) return null;
  const text = value.trim().slice(0, 10);
  if (DATE_ONLY.test(text) && value.trim().length === 10) {
    const [year, month, day] = text.split("-").map(Number);
    return new Date(year, month - 1, day);
  }
  const parsed = parseAppDateTime(value);
  if (!parsed) return null;
  const [y, m, d] = parsed
    .toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE })
    .split("-")
    .map(Number);
  return new Date(y, m - 1, d);
}

/** "23 Oct 2026" for a date or a timestamp (timestamps use the India date). */
export function formatAppDate(
  value?: string | null,
  fallback = "-",
  options: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" }
): string {
  if (!value) return fallback;
  const text = value.trim();
  if (DATE_ONLY.test(text)) {
    // Format the calendar date itself, never shifted by the viewer's time zone
    const date = new Date(`${text}T00:00:00Z`);
    return Number.isNaN(date.getTime())
      ? fallback
      : date.toLocaleDateString("en-IN", { ...options, timeZone: "UTC" });
  }
  const date = parseAppDateTime(text);
  return date ? date.toLocaleDateString("en-IN", { ...options, timeZone: APP_TIME_ZONE }) : fallback;
}

/** "23 Oct 2026, 4:39 pm" in India time. */
export function formatAppDateTime(value?: string | null, fallback = "-"): string {
  const date = parseAppDateTime(value);
  if (!date) return fallback;
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: APP_TIME_ZONE,
  });
}
