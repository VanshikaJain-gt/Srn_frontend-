import Link from "next/link";

export const metadata = {
  title: "Page not found | Sunrise Runners Network",
};

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#fff8f6] px-4 py-16 text-[#261814]">
      <div className="w-full max-w-[32rem] rounded-[1.75rem] bg-white p-8 text-center shadow-sm sm:p-10">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#ab3500]">
          Error 404
        </p>
        <h1 className="mt-3 font-[Sora] text-3xl font-black sm:text-4xl">
          This page went off-route
        </h1>
        <p className="mt-4 text-sm leading-6 text-[#594139]">
          The page you are looking for does not exist or has moved.
        </p>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            href="/"
            className="rounded-full bg-[#ff5a1f] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#e84b14]"
          >
            Back to home
          </Link>
          <Link
            href="/challenges"
            className="rounded-full border border-[#e1bfb5] px-6 py-3 text-sm font-bold text-[#ab3500] transition hover:bg-[#fff1ed]"
          >
            Browse challenges
          </Link>
        </div>
      </div>
    </main>
  );
}
