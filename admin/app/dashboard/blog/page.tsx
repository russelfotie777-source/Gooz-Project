"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, MoreVertical, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { apiFetch, ApiError, Paginated } from "@/lib/api";
import { ARTICLE_TYPE_LABELS, articleUrl, isLive, type Article, type ArticleType } from "@/lib/articles";
import { SkeletonRows } from "@/components/skeleton";
import { confirmDialog } from "@/lib/confirmDialog";
import { formatDate } from "@/lib/format";
import { useUrlState } from "@/lib/urlState";
import { usePageParam } from "@/lib/usePageParam";

const selectClass = "rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-brand-orange/60";

function Status({ article }: { article: Article }) {
  if (!article.is_published) return <span className="rounded-full bg-white/5 px-2.5 py-1 text-xs font-medium text-white/50">Brouillon</span>;
  if (!isLive(article)) return <span className="rounded-full bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-300">Programmé</span>;
  return <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400">Publié</span>;
}

// Gestion de contenu > Blog: the storefront's /blog articles.
export default function BlogPage() {
  const router = useRouter();
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [meta, setMeta] = useState<Paginated<Article>["meta"] | null>(null);
  const [page, setPage] = usePageParam();
  const [search, setSearch] = useUrlState("q");
  const [type, setType] = useUrlState("type");
  const [status, setStatus] = useUrlState("status");
  const [error, setError] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  useEffect(() => {
    const query = new URLSearchParams({ page: String(page), per_page: "20" });
    if (search) query.set("q", search);
    if (type) query.set("type", type);
    if (status) query.set("status", status);

    const timeout = setTimeout(
      () =>
        apiFetch<Paginated<Article>>(`/admin/articles?${query.toString()}`)
          .then((res) => {
            setArticles(res.data);
            setMeta(res.meta);
          })
          .catch(() => setError("Impossible de charger les articles.")),
      search ? 300 : 0
    );
    return () => clearTimeout(timeout);
  }, [page, search, type, status]);

  async function deleteArticle(article: Article) {
    if (!(await confirmDialog(`Supprimer l'article « ${article.title} » ?`))) return;
    try {
      await apiFetch(`/admin/articles/${article.id}`, { method: "DELETE" });
      setArticles((prev) => prev?.filter((item) => item.id !== article.id) ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la suppression.");
    }
  }

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <span>Blog</span>
        <ChevronRight className="h-3 w-3" />
        <span>Articles</span>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Blog</h1>
          <p className="mt-1 text-sm text-white/40">Astuces, guides d&apos;achat et actualités publiés sur la page /blog du site.</p>
        </div>
        <button
          onClick={() => router.push("/dashboard/blog/create")}
          className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-brand-orange to-brand-orange-dark px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-brand-orange/20 hover:brightness-105"
        >
          <Plus className="h-4 w-4" />
          Nouvel article
        </button>
      </div>

      {error && <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      <div className="rounded-2xl border border-white/5 bg-white/[0.03]">
        <div className="flex flex-wrap items-center gap-3 border-b border-white/5 p-4">
          <div className="relative w-full sm:w-auto">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
            <input
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Rechercher"
              className="w-full rounded-lg border border-white/10 bg-white/5 py-2 pl-10 pr-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-brand-orange/60 sm:w-64"
            />
          </div>
          <select
            aria-label="Type"
            value={type}
            onChange={(e) => {
              setPage(1);
              setType(e.target.value);
            }}
            className={selectClass}
          >
            <option value="" className="bg-[#12141c]">Tous les types</option>
            {(Object.keys(ARTICLE_TYPE_LABELS) as ArticleType[]).map((item) => (
              <option key={item} value={item} className="bg-[#12141c]">
                {ARTICLE_TYPE_LABELS[item]}
              </option>
            ))}
          </select>
          <select
            aria-label="Statut"
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className={selectClass}
          >
            <option value="" className="bg-[#12141c]">Tous les statuts</option>
            <option value="published" className="bg-[#12141c]">Publiés et programmés</option>
            <option value="draft" className="bg-[#12141c]">Brouillons</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/5 text-xs uppercase tracking-wide text-white/30">
                <th className="px-5 py-3 font-medium">Article</th>
                <th className="px-5 py-3 font-medium">Type</th>
                <th className="px-5 py-3 font-medium">Statut</th>
                <th className="px-5 py-3 font-medium">Anglais</th>
                <th className="px-5 py-3 font-medium">Publication</th>
                <th className="px-5 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {articles === null && !error && <SkeletonRows columns={6} />}
              {articles?.map((article) => (
                <tr key={article.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
                  <td className="px-5 py-3">
                    <Link href={`/dashboard/blog/${article.id}/edit`} className="flex items-center gap-3">
                      {article.cover_image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={article.cover_image} alt="" className="h-10 w-16 shrink-0 rounded-md object-cover" />
                      ) : (
                        <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded-md bg-white/5 text-white/20">
                          <ImageOff className="h-4 w-4" />
                        </span>
                      )}
                      <span>
                        <span className="block font-medium text-white hover:underline">{article.title}</span>
                        <span className="font-mono text-xs text-white/30">/blog/{article.slug}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-white/70">{ARTICLE_TYPE_LABELS[article.type]}</td>
                  <td className="px-5 py-3">
                    <Status article={article} />
                  </td>
                  <td className="px-5 py-3 text-xs">
                    {article.is_translated ? <span className="text-emerald-400">Traduit</span> : <span className="text-white/30">—</span>}
                  </td>
                  <td className="px-5 py-3 text-white/60">
                    {article.published_at ? formatDate(article.published_at, { dateStyle: "medium" }) : "—"}
                  </td>
                  <td className="relative px-5 py-3 text-right">
                    <button
                      aria-label="Plus d'actions"
                      title="Plus d'actions"
                      onClick={() => setOpenMenuId(openMenuId === article.id ? null : article.id)}
                      className="rounded-lg p-1.5 text-white/40 hover:bg-white/5 hover:text-white"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                    {openMenuId === article.id && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setOpenMenuId(null)} />
                        <div className="absolute right-5 top-11 z-20 w-48 rounded-xl border border-white/10 bg-[#12141c] p-1.5 shadow-2xl">
                          {isLive(article) && (
                            <a
                              href={articleUrl(article.slug)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white"
                            >
                              <ExternalLink className="h-4 w-4" />
                              Voir sur le site
                            </a>
                          )}
                          <Link
                            href={`/dashboard/blog/${article.id}/edit`}
                            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-amber-400 hover:bg-white/5"
                          >
                            <Pencil className="h-4 w-4" />
                            Modifier
                          </Link>
                          <button
                            onClick={() => {
                              setOpenMenuId(null);
                              deleteArticle(article);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-red-400 hover:bg-white/5"
                          >
                            <Trash2 className="h-4 w-4" />
                            Supprimer
                          </button>
                        </div>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {articles?.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-white/30">
            Aucun article. Cliquez sur « Nouvel article » pour écrire le premier.
          </p>
        )}

        {meta && meta.last_page > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-white/5 px-5 py-4">
            <p className="text-xs text-white/30">{meta.total} articles</p>
            <div className="flex items-center gap-2">
              <button
                aria-label="Page précédente"
                title="Page précédente"
                onClick={() => setPage((p) => p - 1)}
                disabled={page <= 1}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-xs font-medium text-white/60">
                {meta.current_page} / {meta.last_page}
              </span>
              <button
                aria-label="Page suivante"
                title="Page suivante"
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
