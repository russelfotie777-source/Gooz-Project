"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Search, Trash2 } from "lucide-react";
import { apiDownload, apiFetch, ApiError, Paginated } from "@/lib/api";
import { SkeletonRows } from "@/components/skeleton";
import { confirmDialog } from "@/lib/confirmDialog";
import { useUrlState } from "@/lib/urlState";
import { usePageParam } from "@/lib/usePageParam";
import { formatDate } from "@/lib/format";
import { Toast } from "@/components/toast";

// Addresses collected by the storefront footer's newsletter form. Nothing
// sends the newsletter from here: the CSV export feeds whatever mailing tool
// is used. Backed by Admin\NewsletterSubscriberController.

type Subscriber = {
  id: number;
  email: string;
  unsubscribed_at: string | null;
  created_at: string;
};

type Counts = { active: number; unsubscribed: number };

type SubscribersResponse = Paginated<Subscriber> & { counts: Counts };

type Tab = "" | "active" | "unsubscribed";

export default function NewsletterPage() {
  const [subscribers, setSubscribers] = useState<Subscriber[] | null>(null);
  const [meta, setMeta] = useState<Paginated<Subscriber>["meta"] | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [page, setPage] = usePageParam();
  const [tab, setTab] = useState<Tab>("active");
  const [search, setSearch] = useUrlState("q");
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  function filterQuery(): URLSearchParams {
    const query = new URLSearchParams();
    if (tab) query.set("status", tab);
    if (search.trim()) query.set("q", search.trim());
    return query;
  }

  useEffect(() => {
    const timeout = setTimeout(() => {
      const query = filterQuery();
      query.set("page", String(page));

      apiFetch<SubscribersResponse>(`/admin/newsletter-subscribers?${query.toString()}`)
        .then((res) => {
          setSubscribers(res.data);
          setMeta(res.meta);
          setCounts(res.counts);
          setError(null);
        })
        .catch(() => setError("Impossible de charger les abonnés."));
    }, search ? 300 : 0);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- filterQuery only reads tab/search
  }, [page, tab, search, reloadKey]);

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      const query = filterQuery().toString();
      await apiDownload(`/admin/newsletter-subscribers/export${query ? `?${query}` : ""}`, "newsletter-abonnes.csv");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  }

  async function handleDelete(subscriber: Subscriber) {
    if (!(await confirmDialog(`Supprimer définitivement ${subscriber.email} de la newsletter ?`))) return;
    try {
      await apiFetch(`/admin/newsletter-subscribers/${subscriber.id}`, { method: "DELETE", toast: false });
      setToast(`${subscriber.email} a été supprimé.`);
      // Stepping back a page when the last row of the last page goes.
      if (subscribers?.length === 1 && page > 1) setPage((p) => p - 1);
      else setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Suppression impossible.");
    }
  }

  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: "active", label: "Abonnés", count: counts?.active },
    { value: "unsubscribed", label: "Désinscrits", count: counts?.unsubscribed },
    { value: "", label: "Tous", count: counts ? counts.active + counts.unsubscribed : undefined },
  ];

  return (
    <div className="text-white">
      {toast && <Toast title="Abonné supprimé" message={toast} onClose={closeToast} />}

      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Newsletter</h1>
          <p className="mt-1 text-sm text-white/40">
            Adresses inscrites via le formulaire en bas de page du site. L&apos;export CSV reprend l&apos;onglet et la
            recherche en cours.
          </p>
        </div>

        <button
          onClick={handleExport}
          disabled={exporting}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-brand-orange px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {exporting ? "Export..." : "Exporter en CSV"}
        </button>
      </div>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/5 bg-white/[0.03] p-1.5">
          {tabs.map((t) => (
            <button
              key={t.value || "all"}
              onClick={() => {
                setPage(1);
                setTab(t.value);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                tab === t.value ? "bg-brand-orange text-white" : "text-white/50 hover:text-white"
              }`}
            >
              {t.label}
              {t.count !== undefined && <span className="ml-1.5 opacity-70">({t.count})</span>}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-auto">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Rechercher un email..."
            className="w-full sm:w-64 rounded-lg border border-white/10 bg-white/5 py-2 pl-10 pr-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-brand-orange/60"
          />
        </div>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      <div className="rounded-2xl border border-white/5 bg-white/[0.03]">
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-white/5 text-xs uppercase tracking-wide text-white/30">
              <th className="px-5 py-3 font-medium">Email</th>
              <th className="px-5 py-3 font-medium">Statut</th>
              <th className="px-5 py-3 font-medium">Inscrit le</th>
              <th className="px-5 py-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {subscribers === null && !error && <SkeletonRows columns={4} />}
            {subscribers?.map((subscriber) => (
              <tr key={subscriber.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
                <td className="px-5 py-3 font-medium text-white">{subscriber.email}</td>
                <td className="px-5 py-3">
                  {subscriber.unsubscribed_at ? (
                    <span
                      className="rounded-full bg-white/5 px-2.5 py-1 text-xs font-medium text-white/50"
                      title={`Désinscrit le ${formatDate(subscriber.unsubscribed_at)}`}
                    >
                      Désinscrit
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400">
                      Actif
                    </span>
                  )}
                </td>
                <td className="px-5 py-3 text-white/60">{formatDate(subscriber.created_at)}</td>
                <td className="px-5 py-3 text-right">
                  <button
                    onClick={() => handleDelete(subscriber)}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-red-400 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Supprimer
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        {subscribers?.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-white/30">Aucun abonné trouvé.</p>
        )}

        {meta && meta.last_page > 1 && (
          <div className="flex items-center justify-between border-t border-white/5 px-5 py-4">
            <p className="text-xs text-white/30">
              {meta.total} résultat{meta.total > 1 ? "s" : ""}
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
    </div>
  );
}
