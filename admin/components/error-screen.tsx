"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

/**
 * Shown instead of a blank screen when a page crashes while rendering:
 * explains what happened and offers to retry or go back to the dashboard.
 */
export function ErrorScreen({
  error,
  onRetry,
  fullScreen = false,
}: {
  error: Error & { digest?: string };
  onRetry: () => void;
  fullScreen?: boolean;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      className={`flex flex-col items-center justify-center px-4 text-center text-white animate-fade-in-up ${
        fullScreen ? "min-h-screen bg-[#0b0d12]" : "min-h-[60vh]"
      }`}
    >
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400">
        <AlertTriangle className="h-7 w-7" />
      </div>
      <h1 className="text-xl font-semibold">Une erreur est survenue</h1>
      <p className="mt-2 max-w-md text-sm text-white/50">
        Cette page n&apos;a pas pu s&apos;afficher. Réessayez ; si le problème continue, revenez au tableau de
        bord et prévenez l&apos;équipe technique.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-orange px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110"
        >
          <RotateCcw className="h-4 w-4" />
          Réessayer
        </button>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-white/70 transition-colors hover:bg-white/5 hover:text-white"
        >
          <Home className="h-4 w-4" />
          Tableau de bord
        </Link>
      </div>
      {error.digest && <p className="mt-6 text-xs text-white/25">Référence : {error.digest}</p>}
    </div>
  );
}
