"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { ArticleForm } from "@/components/article-form";

export default function CreateArticlePage() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(formData: FormData) {
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch("/admin/articles", { method: "POST", body: formData });
      router.push("/dashboard/blog");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la création.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <Link href="/dashboard/blog" className="hover:text-white/70">
          Blog
        </Link>
        <ChevronRight className="h-3 w-3" />
        <span>Créer</span>
      </div>

      <h1 className="mb-6 text-2xl font-bold">Nouvel article</h1>

      <ArticleForm
        submitting={submitting}
        error={error}
        submitLabel="Créer"
        onCancel={() => router.push("/dashboard/blog")}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
