"use client";

import { ErrorScreen } from "@/components/error-screen";

// A crash in a dashboard page: the menu stays usable around this message.
export default function DashboardError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return <ErrorScreen error={error} onRetry={unstable_retry} />;
}
