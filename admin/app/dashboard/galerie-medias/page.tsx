"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileArchive, ImageOff, Loader2, Search, X } from "lucide-react";
import { apiDownload, apiFetch, ApiError } from "@/lib/api";

// Galerie médias: every image uploaded through the admin, organized by what
// it belongs to, so a photo whose original copy got lost can always be found
// and downloaded again (full quality). Read-only: nothing here deletes a
// file. Backed by GET /admin/media (Admin\MediaLibraryController).

type MediaType = "products" | "banners" | "categories" | "brands" | "app-promo" | "orphans";

type MediaFile = {
  path: string;
  url: string;
  thumbnail_url: string;
  label: string | null;
};

type MediaGroup = {
  key: string;
  title: string;
  subtitle: string | null;
  badge: string | null;
  product_id?: number;
  images: MediaFile[];
};

type MediaResponse = {
  data: MediaGroup[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
  counts: Partial<Record<MediaType, number>>;
};

const TABS: { type: MediaType; label: string; hint: string }[] = [
  { type: "products", label: "Produits", hint: "Toutes les photos de chaque produit." },
  { type: "banners", label: "Bannières", hint: "Images des bannières de la boutique." },
  { type: "categories", label: "Catégories", hint: "Images des catégories." },
  { type: "brands", label: "Marques", hint: "Logos des marques." },
  { type: "app-promo", label: "Widget app", hint: "Images du widget de téléchargement de l'application." },
  {
    type: "orphans",
    label: "Fichiers non liés",
    hint: "Images encore stockées mais plus rattachées à rien : produits supprimés, images remplacées… À récupérer si besoin.",
  },
];

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

export default function MediaGalleryPage() {
  const [type, setType] = useState<MediaType>("products");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<MediaResponse | null>(null);
  const [counts, setCounts] = useState<MediaResponse["counts"]>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ file: MediaFile; title: string } | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  // Debounced search: waits for the admin to stop typing.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ type, page: String(page) });
    if (search) params.set("q", search);

    apiFetch<MediaResponse>(`/admin/media?${params}`)
      .then((res) => {
        if (cancelled) return;
        setResult(res);
        setCounts(res.counts);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Impossible de charger la galerie.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [type, search, page]);

  function changeTab(next: MediaType) {
    if (next === type) return;
    setType(next);
    setPage(1);
    setResult(null);
  }

  async function download(key: string, path: string, fallbackName: string) {
    setDownloading(key);
    setError(null);
    try {
      await apiDownload(path, fallbackName);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Téléchargement impossible.");
    } finally {
      setDownloading(null);
    }
  }

  function downloadFile(file: MediaFile) {
    return download(file.path, `/admin/media/download?path=${encodeURIComponent(file.path)}`, fileName(file.path));
  }

  const activeTab = TABS.find((tab) => tab.type === type)!;
  const groups = result?.data ?? [];
  const isProducts = type === "products";

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <span>Gestion de contenu</span>
        <ChevronRight className="h-3 w-3" />
        <span>Galerie médias</span>
      </div>

      <div className="mb-6">
        <h1 className="text-2xl font-bold">Galerie médias</h1>
        <p className="mt-1 text-sm text-white/40">
          Toutes les images déjà uploadées sur le site, classées par usage. Cliquez sur une image pour
          l&apos;agrandir, téléchargez-la en qualité d&apos;origine.
        </p>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const count = counts[tab.type];
          const active = tab.type === type;
          return (
            <button
              key={tab.type}
              onClick={() => changeTab(tab.type)}
              className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
                active
                  ? "border-brand-orange/40 bg-brand-orange/10 text-brand-orange"
                  : "border-white/10 bg-white/[0.03] text-white/60 hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              {tab.label}
              {count !== undefined && (
                <span className={`rounded-full px-1.5 text-xs ${active ? "bg-brand-orange/20" : "bg-white/10"}`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-white/40">{activeTab.hint}</p>
        <label className="flex w-full max-w-xs items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm focus-within:border-brand-orange/40">
          <Search className="h-4 w-4 text-white/30" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isProducts ? "Nom ou référence du produit" : type === "orphans" ? "Nom de fichier ou dossier" : "Rechercher"}
            className="w-full bg-transparent text-white placeholder:text-white/30 focus:outline-none"
          />
        </label>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>
      )}

      {loading && !result ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-white/40">
          <Loader2 className="h-4 w-4 animate-spin" />
          {type === "orphans" ? "Analyse du stockage…" : "Chargement…"}
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/5 bg-white/[0.03] py-16 text-sm text-white/30">
          <ImageOff className="h-6 w-6" />
          {search ? "Aucune image ne correspond à cette recherche." : "Aucune image dans cette catégorie."}
        </div>
      ) : isProducts ? (
        <div className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
          {groups.map((group) => (
            <section key={group.key} className="rounded-2xl border border-white/5 bg-white/[0.03] p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-semibold">{group.title}</h2>
                    {group.badge && (
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-white/50">{group.badge}</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-white/40">
                    {[group.subtitle, `${group.images.length} photo${group.images.length > 1 ? "s" : ""}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {group.product_id !== undefined && (
                  <button
                    onClick={() =>
                      download(group.key, `/admin/media/products/${group.product_id}/zip`, `produit-${group.product_id}-photos.zip`)
                    }
                    disabled={downloading === group.key}
                    className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/70 hover:bg-white/5 hover:text-white disabled:opacity-50"
                  >
                    {downloading === group.key ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileArchive className="h-3.5 w-3.5" />
                    )}
                    Tout télécharger (ZIP)
                  </button>
                )}
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
                {group.images.map((file, index) => (
                  <Tile
                    key={file.path}
                    file={file}
                    caption={file.label ? `Photo ${index + 1} · ${file.label}` : `Photo ${index + 1}`}
                    downloading={downloading === file.path}
                    onPreview={() => setPreview({ file, title: group.title })}
                    onDownload={() => downloadFile(file)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div
          className={`grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-5 ${
            loading ? "opacity-60" : ""
          }`}
        >
          {groups.map((group) => (
            <Tile
              key={group.key}
              file={group.images[0]}
              caption={group.title}
              subcaption={group.subtitle ?? group.badge}
              downloading={downloading === group.images[0].path}
              onPreview={() => setPreview({ file: group.images[0], title: group.title })}
              onDownload={() => downloadFile(group.images[0])}
            />
          ))}
        </div>
      )}

      {result && result.meta.last_page > 1 && (
        <div className="mt-6 flex items-center justify-between">
          <p className="text-xs text-white/40">
            {result.meta.total} {isProducts ? "produit" : "image"}
            {result.meta.total > 1 ? "s" : ""}
          </p>
          <div className="flex items-center gap-2">
            <button aria-label="Page précédente" title="Page précédente"
              onClick={() => setPage((p) => p - 1)}
              disabled={page <= 1 || loading}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/60 hover:bg-white/5 disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs text-white/60">
              {result.meta.current_page} / {result.meta.last_page}
            </span>
            <button aria-label="Page suivante" title="Page suivante"
              onClick={() => setPage((p) => p + 1)}
              disabled={page >= result.meta.last_page || loading}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/60 hover:bg-white/5 disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6" onClick={() => setPreview(null)}>
          <div
            className="flex max-h-full w-full max-w-4xl flex-col rounded-2xl border border-white/10 bg-[#12141c] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="truncate font-semibold">{preview.title}</p>
                <p className="truncate text-xs text-white/40">{preview.file.path}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  onClick={() => downloadFile(preview.file)}
                  disabled={downloading === preview.file.path}
                  className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-brand-orange to-brand-orange-dark px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {downloading === preview.file.path ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Télécharger
                </button>
                <button aria-label="Fermer" title="Fermer" onClick={() => setPreview(null)} className="rounded-lg p-1.5 text-white/40 hover:bg-white/5 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview.file.url} alt={preview.title} className="mx-auto max-h-[75vh] rounded-lg object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}

function Tile({
  file,
  caption,
  subcaption,
  downloading,
  onPreview,
  onDownload,
}: {
  file: MediaFile;
  caption: string | null;
  subcaption?: string | null;
  downloading: boolean;
  onPreview: () => void;
  onDownload: () => void;
}) {
  return (
    <div className="group overflow-hidden rounded-xl border border-white/10 bg-black/20">
      <button onClick={onPreview} className="block aspect-square w-full bg-white" title="Agrandir">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={file.thumbnail_url} alt={caption ?? ""} loading="lazy" className="h-full w-full object-contain" />
      </button>
      <div className="flex items-center gap-2 px-2.5 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-white/80" title={caption ?? fileName(file.path)}>
            {caption ?? fileName(file.path)}
          </p>
          {subcaption && <p className="truncate text-[11px] text-white/40">{subcaption}</p>}
        </div>
        <button aria-label="Télécharger"
          onClick={onDownload}
          disabled={downloading}
          title="Télécharger"
          className="shrink-0 rounded-md p-1.5 text-white/50 hover:bg-white/10 hover:text-white disabled:opacity-50"
        >
          {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}
