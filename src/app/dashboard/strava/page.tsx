import { Suspense } from "react";

import StravaSettings from "@/components/strava/StravaSettings";

export const metadata = {
  title: "Strava Sync | Sunrise Runners Network",
};

export default function StravaPage() {
  return (
    <Suspense fallback={null}>
      <StravaSettings />
    </Suspense>
  );
}
