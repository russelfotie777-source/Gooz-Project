"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, Star, Trash2 } from "lucide-react";
import { apiFetch, ApiError, Paginated } from "@/lib/api";
import { confirmDialog } from "@/lib/confirmDialog";
import { formatDate } from "@/lib/format";
import { Toast } from "@/components/toast";

// Customer reviews waiting for moderation. A review left on a product page
// stays hidden until approved here; approving it publishes it on that
// product's page. Backed by Admin\ReviewController.

type Review = {
  id: number;
  user: { id: number; name: string } | null;
  guest_name: string | null;
  product_id: number;
  product: { id: number; name: string; slug: string } | null;
  rating: number;
  comment: string | null;
  created_at: string;
};

export default function AvisPage() {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [meta, setMeta] = useState<Paginated<Review>["meta"] | null>(null);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ title: string; message: string } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    apiFetch<Paginated<Review>>(`/admin/reviews?page=${page}`)
      .then((res) => {
        setReviews(res.data);
        setMeta(res.meta);
        setError(null);
      })
      .catch(() => setError("Impossible de charger les avis."));
  }, [page, reloadKey]);

  // After a review leaves the list: reload the page so the next ones move
  // up, or step back if it was the last one on the last page.
  function afterRemoval() {
    if (reviews?.length === 1 && page > 1) setPage((p) => p - 1);
    else setReloadKey((k) => k + 1);
  }

  async function approve(review: Review) {
    setBusyId(review.id);
    try {
      await apiFetch(`/admin/reviews/${review.id}/approve`, { method: "PATCH", toast: false });
      setToast({ title: "Avis approuvé", message: `L'avis de ${authorName(review)} est maintenant visible sur le site.` });
      afterRemoval();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de l'approbation.");
    } finally {
      setBusyId(null);
    }
  }

  async function reject(review: Review) {
    if (!(await confirmDialog(`Supprimer définitivement l'avis de ${authorName(review)} ?`))) return;
    setBusyId(review.id);
    try {
      await apiFetch(`/admin/reviews/${review.id}`, { method: "DELETE", toast: false });
      setToast({ title: "Avis supprimé", message: `L'avis de ${authorName(review)} a été supprimé.` });
      afterRemoval();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la suppression.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="text-white">
      {toast && <Toast title={toast.title} message={toast.message} onClose={closeToast} />}

      <div className="mb-6">
        <h1 className="text-2xl font-bold">
          Avis clients
          {meta && meta.total > 0 && (
            <span className="ml-3 rounded-full bg-brand-orange/15 px-2.5 py-1 align-middle text-xs font-semibold text-brand-orange">
              {meta.total} en attente
            </span>
          )}
        </h1>
        <p className="mt-1 text-sm text-white/40">
          Les avis laissés sur le site restent cachés jusqu&apos;à leur approbation. « Approuver » les publie sur la page
          du produit.
        </p>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {reviews?.length === 0 && (
        <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-10 text-center">
          <p className="text-sm text-white/30">Aucun avis en attente de modération.</p>
        </div>
      )}

      <div className="flex flex-col gap-3">
        {reviews?.map((review) => (
          <div
            key={review.id}
            className="flex items-start justify-between gap-4 rounded-2xl border border-white/5 bg-white/[0.03] p-5"
          >
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium text-white">{authorName(review)}</span>
                <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] font-medium text-white/50">
                  {review.user ? "Client inscrit" : "Visiteur"}
                </span>
                <span className="text-xs text-white/40">{formatDate(review.created_at)}</span>
              </div>

              <p className="mb-2 text-sm text-white/50">
                Produit :{" "}
                {review.product ? (
                  <Link
                    href={`/dashboard/produits/${review.product.id}/edit`}
                    className="font-medium text-brand-blue hover:underline"
                  >
                    {review.product.name}
                  </Link>
                ) : (
                  <span className="text-white/40">produit supprimé (#{review.product_id})</span>
                )}
              </p>

              <div className="mb-2 flex gap-0.5" aria-label={`${review.rating} sur 5`}>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    className={`h-4 w-4 ${i < review.rating ? "fill-brand-orange text-brand-orange" : "text-white/15"}`}
                  />
                ))}
              </div>

              {review.comment ? (
                <p className="whitespace-pre-line break-words text-sm text-white/70">{review.comment}</p>
              ) : (
                <p className="text-sm italic text-white/30">Pas de commentaire, note seule.</p>
              )}
            </div>

            <div className="flex shrink-0 gap-2">
              <button
                onClick={() => approve(review)}
                disabled={busyId === review.id}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-400 transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                Approuver
              </button>
              <button
                onClick={() => reject(review)}
                disabled={busyId === review.id}
                className="flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/20 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Supprimer
              </button>
            </div>
          </div>
        ))}
      </div>

      {meta && meta.last_page > 1 && (
        <div className="mt-4 flex items-center justify-between rounded-2xl border border-white/5 bg-white/[0.03] px-5 py-4">
          <p className="text-xs text-white/30">
            {meta.total} avis en attente
          </p>
          <div className="flex items-center gap-2">
            <button aria-label="Page précédente" title="Page précédente"
              onClick={() => setPage((p) => p - 1)}
              disabled={page <= 1}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-medium text-white/60">
              {meta.current_page} / {meta.last_page}
            </span>
            <button aria-label="Page suivante" title="Page suivante"
              onClick={() => setPage((p) => p + 1)}
              disabled={page >= meta.last_page}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function authorName(review: Review): string {
  return review.user?.name ?? review.guest_name ?? "Visiteur anonyme";
}
