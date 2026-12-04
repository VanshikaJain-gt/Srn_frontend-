import Image from "next/image";

/**
 * Strava brand elements, following https://developers.strava.com/guidelines/ :
 * - 1.1 "Connect with Strava" button: the official orange SVG, unmodified, 48px high (public/strava/)
 * - 1.2 "Powered by Strava" logo: the official orange horizontal SVG, unmodified (public/strava/)
 * - "View on Strava" text links: bold, underlined, orange #FC5200
 * Source files: developers.strava.com/downloads/1.1-Connect-with-Strava-Buttons.zip and
 * 1.2-Strava-API-Logos.zip (copied as-is; never recolour, crop or animate them).
 */
export const STRAVA_ORANGE = "#FC5200";

/** Official button asset: 237 x 48 at 1x (SVG, sharp at any pixel density). */
const CONNECT_BUTTON = { src: "/strava/btn_strava_connect_with_orange.svg", width: 237, height: 48 };
/** Official "Powered by Strava" horizontal logo: 365 x 37 artboard, shown at 148 x 15. */
const POWERED_BY = { src: "/strava/api_logo_pwrdBy_strava_horiz_orange.svg", width: 148, height: 15 };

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
    <div className="inline-flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || busy}
        aria-label="Connect with Strava"
        data-testid="strava-connect-button"
        className="inline-flex h-12 rounded-md p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FC5200] disabled:cursor-not-allowed"
      >
        <Image
          src={CONNECT_BUTTON.src}
          width={CONNECT_BUTTON.width}
          height={CONNECT_BUTTON.height}
          alt="Connect with Strava"
          unoptimized
          priority
        />
      </button>
      {busy && (
        <span role="status" className="text-sm font-semibold text-[#594139]">
          Opening Strava...
        </span>
      )}
    </div>
  );
}

export function PoweredByStrava({ className = "" }: { className?: string }) {
  return (
    <p data-testid="powered-by-strava" className={`inline-flex items-center ${className}`}>
      <Image src={POWERED_BY.src} width={POWERED_BY.width} height={POWERED_BY.height} alt="Powered by Strava" unoptimized />
    </p>
  );
}

/** Marks a run imported from Strava (owner and admin views only). Text only: no Strava logo as an icon. */
export function StravaBadge() {
  return (
    <span
      data-testid="strava-badge"
      className="inline-flex w-fit items-center rounded-full bg-[#fff0e8] px-3 py-1 text-xs font-bold text-[#FC5200]"
    >
      From Strava
    </span>
  );
}

/** Strava's "manual" flag: the runner typed this activity in on Strava (not GPS-recorded). Owner/admin only. */
export function StravaManualEntryBadge() {
  return (
    <span
      data-testid="strava-manual-badge"
      title="Typed in by hand on Strava, not recorded with GPS"
      className="inline-flex w-fit items-center rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800"
    >
      Strava: Manual entry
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
