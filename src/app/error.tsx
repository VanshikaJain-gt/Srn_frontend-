"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Shown when a page crashes while rendering; the rest of the site keeps working. */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#fff8f6] px-4 py-16 text-[#261814]">
      <div
        role="alert"
        className="w-full max-w-[32rem] rounded-[1.75rem] bg-white p-8 text-center shadow-sm sm:p-10"
      >
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#ab3500]">
          Something went wrong
        </p>
        <h1 className="mt-3 font-[Sora] text-3xl font-black sm:text-4xl">
          We tripped on this page
        </h1>
        <p className="mt-4 text-sm leading-6 text-[#594139]">
          An unexpected error stopped this page from loading. Please try again,
          or go back to the home page.
        </p>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={reset}
            className="rounded-full bg-[#ff5a1f] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#e84b14]"
          >
            Try again
          </button>
          <Link
            href="/"
            className="rounded-full border border-[#e1bfb5] px-6 py-3 text-sm font-bold text-[#ab3500] transition hover:bg-[#fff1ed]"
          >
            Back to home
          </Link>
        </div>
      </div>
    </main>
  );
}
