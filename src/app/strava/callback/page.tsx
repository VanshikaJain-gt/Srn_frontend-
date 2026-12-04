import { Suspense } from "react";

import StravaCallback from "@/components/strava/StravaCallback";

export const metadata = {
  title: "Connecting Strava | Sunrise Runners Network",
};

export default function StravaCallbackPage() {
  return (
    <Suspense fallback={null}>
      <StravaCallback />
    </Suspense>
  );
}
