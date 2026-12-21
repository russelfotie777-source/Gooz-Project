"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { BannerForm } from "@/components/banner-form";
import { isBannerLocation } from "@/lib/bannerLocations";

// useSearchParams needs a Suspense boundary to prerender the page.
export default function CreateBannerPage() {
  return (
    <Suspense>
      <CreateBanner />
    </Suspense>
  );
}

function CreateBanner() {
  const router = useRouter();
  // "Ajouter" from a slot of the list preselects that slot.
  const requested = useSearchParams().get("location");
  const location = isBannerLocation(requested) ? requested : undefined;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  async function handleSubmit(formData: FormData, addAnother: boolean) {
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch("/banners", { method: "POST", body: formData });
      if (addAnother) {
        setFormKey((k) => k + 1);
      } else {
        router.push("/dashboard/bannieres");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la création.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="-m-8 min-h-screen bg-[#0b0d12] p-8 text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <Link href="/dashboard/bannieres" className="hover:text-white/70">
          Bannières
        </Link>
        <ChevronRight className="h-3 w-3" />
        <span>Créer</span>
      </div>

      <h1 className="mb-6 text-2xl font-bold">Créer Bannière</h1>

      <BannerForm
        key={formKey}
        initial={location ? { location } : undefined}
        submitting={submitting}
        error={error}
        showAddAnother
        submitLabel="Créer"
        onCancel={() => router.push("/dashboard/bannieres")}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
