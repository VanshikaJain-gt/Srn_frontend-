/**
 * Strava brand elements, following https://developers.strava.com/guidelines/ :
 * - "Connect with Strava" button (orange, 48px high) that leads to strava.com/oauth/authorize
 * - "Powered by Strava" text attribution wherever Strava data is shown
 * - "View on Strava" text links (bold, orange #FC5200)
 * TODO(owner): replace the text button/attribution with the official SVG assets from the
 * guidelines page (1.1 Connect with Strava, 1.2 Powered by Strava) once downloaded into /public.
 */
export const STRAVA_ORANGE = "#FC5200";

export function StravaLogoMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169" />
    </svg>
  );
}

export function ConnectWithStravaButton({
  onClick,
  disabled,
  busy,
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      data-testid="strava-connect-button"
      className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-[#FC5200] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#e34a00] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <StravaLogoMark />
      {busy ? "Opening Strava..." : "Connect with Strava"}
    </button>
  );
}

export function PoweredByStrava({ className = "" }: { className?: string }) {
  return (
    <p
      data-testid="powered-by-strava"
      className={`inline-flex items-center gap-1 text-xs font-bold text-[#FC5200] ${className}`}
    >
      <StravaLogoMark className="h-3.5 w-3.5" />
      Powered by Strava
    </p>
  );
}

export function StravaBadge() {
  return (
    <span
      data-testid="strava-badge"
      className="inline-flex w-fit items-center gap-1 rounded-full bg-[#fff0e8] px-3 py-1 text-xs font-bold text-[#FC5200]"
    >
      <StravaLogoMark className="h-3 w-3" />
      Strava
    </span>
  );
}

export function ViewOnStravaLink({ href, className = "" }: { href: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="strava-view-link"
      className={`inline-flex text-xs font-bold text-[#FC5200] underline ${className}`}
    >
      View on Strava
    </a>
  );
}
