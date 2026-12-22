"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/error-screen";

// Last resort, when the root layout itself fails: replaces it, so it brings
// its own <html> and <body>.
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <html lang="fr">
      <body className="antialiased">
        <title>Erreur · Shopitech Admin</title>
        <ErrorScreen error={error} onRetry={unstable_retry} fullScreen />
      </body>
    </html>
  );
}
