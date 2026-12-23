"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronRight, ExternalLink } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { articleUrl, isLive, type Article } from "@/lib/articles";
import { useGoBack } from "@/lib/useGoBack";
import { ArticleForm } from "@/components/article-form";
import { PageSkeleton } from "@/components/skeleton";

export default function EditArticlePage() {
  const params = useParams<{ id: string }>();
  const articleId = Number(params.id);
  const goBack = useGoBack("/dashboard/blog");

  const [article, setArticle] = useState<Article | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ data: Article }>(`/admin/articles/${articleId}`)
      .then((res) => setArticle(res.data))
      .catch(() => setLoadError("Impossible de charger cet article."));
  }, [articleId]);

  async function handleSubmit(formData: FormData) {
    setError(null);
    setSubmitting(true);
    try {
      formData.append("_method", "PUT");
      await apiFetch(`/admin/articles/${articleId}`, { method: "POST", body: formData });
      goBack();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la mise à jour.");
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
        <span>Modifier</span>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Modifier l&apos;article</h1>
        {article && isLive(article) && (
          <a
            href={articleUrl(article.slug)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg border border-white/10 px-4 py-2 text-sm text-white/80 hover:bg-white/5"
          >
            <ExternalLink className="h-4 w-4" />
            Voir sur le site
          </a>
        )}
      </div>

      {loadError && <p className="text-red-300">{loadError}</p>}
      {!article && !loadError && <PageSkeleton />}
      {article && (
        <ArticleForm
          initial={article}
          submitting={submitting}
          error={error}
          submitLabel="Enregistrer"
          onCancel={goBack}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
