"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronRight, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { PageSkeleton } from "@/components/skeleton";
import { confirmDialog } from "@/lib/confirmDialog";
import { BANNER_SLOTS, type BannerLinkType, type BannerLocation } from "@/lib/bannerLocations";

type Banner = {
  id: number;
  title: string | null;
  image: string;
  mobile_image: string | null;
  link_type: BannerLinkType;
  link_url: string | null;
  product: { id: number; name: string } | null;
  location: BannerLocation;
  position: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
};

function linkLabel(banner: Banner): string {
  if (banner.link_type === "product") return banner.product ? `Produit : ${banner.product.name}` : "Produit hors ligne";
  if (banner.link_type === "none" || !banner.link_url) return "Aucun lien";
  return banner.link_url;
}

/** Inactive, not started yet or ended: not on the site right now. */
function hiddenReason(banner: Banner): string | null {
  const now = Date.now();
  if (!banner.is_active) return "Désactivée";
  if (banner.starts_at && new Date(banner.starts_at).getTime() > now) return "Programmée";
  if (banner.ends_at && new Date(banner.ends_at).getTime() < now) return "Terminée";
  return null;
}

export default function BannersPage() {
  const [banners, setBanners] = useState<Banner[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function load() {
    apiFetch<{ data: Banner[] }>("/admin/banners")
      .then((res) => setBanners(res.data))
      .catch(() => setError("Impossible de charger les bannières."));
  }

  useEffect(load, []);

  async function update(id: number, fields: Record<string, string>) {
    const formData = new FormData();
    formData.set("_method", "PUT");
    for (const [key, value] of Object.entries(fields)) formData.set(key, value);
    await apiFetch(`/banners/${id}`, { method: "POST", body: formData });
  }

  async function toggleActive(banner: Banner) {
    try {
      await update(banner.id, { is_active: banner.is_active ? "0" : "1" });
      setBanners((prev) => prev?.map((b) => (b.id === banner.id ? { ...b, is_active: !b.is_active } : b)) ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la mise à jour.");
    }
  }

  // Swaps the positions of two neighbours of the same slot.
  async function move(slotBanners: Banner[], index: number, delta: -1 | 1) {
    const a = slotBanners[index];
    const b = slotBanners[index + delta];
    if (!a || !b || busy) return;
    setBusy(true);
    try {
      // Equal positions (old rows) would swap to the same order.
      const posA = a.position === b.position ? b.position + delta : b.position;
      await update(a.id, { position: String(posA) });
      await update(b.id, { position: String(a.position) });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec du déplacement.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteBanner(id: number) {
    if (!(await confirmDialog("Supprimer cette bannière ?"))) return;
    try {
      await apiFetch(`/banners/${id}`, { method: "DELETE" });
      setBanners((prev) => prev?.filter((b) => b.id !== id) ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la suppression.");
    }
  }

  const slots = BANNER_SLOTS.map((slot) => ({
    slot,
    items: (banners ?? []).filter((b) => b.location === slot.value).sort((x, y) => x.position - y.position || x.id - y.id),
  })).filter(({ slot, items }) => !slot.legacy || items.length > 0);

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <span>Bannières</span>
        <ChevronRight className="h-3 w-3" />
        <span>Liste</span>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Bannières</h1>
          <p className="mt-1 text-sm text-white/40">
            Toutes les images publicitaires du site, emplacement par emplacement, dans l&apos;ordre d&apos;affichage.
            Un emplacement vide n&apos;affiche rien.
          </p>
        </div>
        <Link
          href="/dashboard/bannieres/create"
          className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-brand-orange to-brand-orange-dark px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-brand-orange/20 hover:brightness-105"
        >
          <Plus className="h-4 w-4" />
          Ajouter une bannière
        </Link>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {!banners && !error && <PageSkeleton withTitle={false} />}

      {banners && (
        <div className="flex flex-col gap-5">
          {slots.map(({ slot, items }) => (
            <section key={slot.value} className="rounded-2xl border border-white/5 bg-white/[0.03]">
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-white/5 px-5 py-4">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 font-semibold">
                    {slot.label}
                    <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium text-white/50">
                      {items.length}
                    </span>
                  </h2>
                  <p className="mt-1 text-xs text-white/40">{slot.where}</p>
                  <p className="mt-0.5 text-xs text-white/30">
                    Taille conseillée : {slot.size}
                    {slot.mobileSize && ` · téléphone : ${slot.mobileSize}`}
                  </p>
                </div>
                {!slot.legacy && (
                  <Link
                    href={`/dashboard/bannieres/create?location=${slot.value}`}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/70 hover:bg-white/5"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ajouter
                  </Link>
                )}
              </header>

              {items.length === 0 ? (
                <p className="px-5 py-4 text-sm text-white/30">Aucune bannière : rien ne s&apos;affiche ici.</p>
              ) : (
                <ul>
                  {items.map((banner, index) => {
                    const hidden = hiddenReason(banner);
                    return (
                      <li
                        key={banner.id}
                        className="flex items-center gap-4 border-b border-white/5 px-5 py-3 last:border-0 hover:bg-white/[0.02]"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={banner.image}
                          alt={banner.title ?? "Bannière"}
                          className={`h-12 w-24 shrink-0 rounded-lg bg-white/5 object-cover ring-1 ring-white/10 ${
                            hidden ? "opacity-40" : ""
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                            <span className="truncate">{banner.title ?? "—"}</span>
                            {hidden && (
                              <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-white/50">{hidden}</span>
                            )}
                            {banner.mobile_image && (
                              <span className="rounded-full bg-brand-blue/10 px-2 py-0.5 text-[11px] text-brand-blue">
                                + image téléphone
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-white/40">
                            {banner.link_type === "external" && <ExternalLink className="h-3 w-3 shrink-0" />}
                            <span className="truncate">{linkLabel(banner)}</span>
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            title="Monter"
                            aria-label="Monter"
                            disabled={index === 0 || busy}
                            onClick={() => move(items, index, -1)}
                            className="rounded-lg p-1.5 text-white/40 hover:bg-white/5 hover:text-white disabled:opacity-20"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Descendre"
                            aria-label="Descendre"
                            disabled={index === items.length - 1 || busy}
                            onClick={() => move(items, index, 1)}
                            className="rounded-lg p-1.5 text-white/40 hover:bg-white/5 hover:text-white disabled:opacity-20"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                        </div>

                        <button
                          type="button"
                          title={banner.is_active ? "Désactiver" : "Activer"}
                          style={{ marginRight: 8 }}
                          aria-label={banner.is_active ? "Désactiver" : "Activer"}
                          onClick={() => toggleActive(banner)}
                          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                            banner.is_active ? "bg-brand-orange" : "bg-white/10"
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                              banner.is_active ? "translate-x-5" : "translate-x-0.5"
                            }`}
                          />
                        </button>

                        <Link
                          href={`/dashboard/bannieres/${banner.id}/edit`}
                          title="Modifier"
                          aria-label="Modifier"
                          className="rounded-lg p-1.5 text-amber-400 hover:bg-white/5"
                        >
                          <Pencil className="h-4 w-4" />
                        </Link>
                        <button
                          type="button"
                          title="Supprimer"
                          aria-label="Supprimer"
                          onClick={() => deleteBanner(banner.id)}
                          className="rounded-lg p-1.5 text-red-400 hover:bg-white/5"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
