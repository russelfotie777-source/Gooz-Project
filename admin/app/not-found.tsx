import type { Metadata } from "next";
import Link from "next/link";
import { Compass, Home } from "lucide-react";

export const metadata: Metadata = {
  title: "Page introuvable · Shopitech Admin",
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-1 flex-col items-center justify-center bg-[#0b0d12] px-4 text-center text-white">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-orange/10 text-brand-orange">
        <Compass className="h-7 w-7" />
      </div>
      <h1 className="text-xl font-semibold">Page introuvable</h1>
      <p className="mt-2 max-w-md text-sm text-white/50">
        Cette adresse ne correspond à aucune page de l&apos;administration.
      </p>
      <Link
        href="/dashboard"
        className="mt-6 inline-flex items-center gap-2 rounded-lg bg-brand-orange px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110"
      >
        <Home className="h-4 w-4" />
        Tableau de bord
      </Link>
    </div>
  );
}
