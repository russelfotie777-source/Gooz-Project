"use client";

import { ErrorScreen } from "@/components/error-screen";

// Crashes outside the dashboard (login page…).
export default function RootError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return <ErrorScreen error={error} onRetry={unstable_retry} fullScreen />;
}
