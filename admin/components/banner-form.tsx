"use client";

import { useEffect, useState } from "react";
import { UploadCloud } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { BANNER_SLOTS, bannerSlot, type BannerLinkType, type BannerLocation } from "@/lib/bannerLocations";

export type ProductOption = { id: number; name: string };

export type BannerFormValues = {
  title: string;
  description: string;
  show_overlay: boolean;
  link_type: BannerLinkType;
  link_url: string;
  product_id: number | null;
  product_name: string;
  location: BannerLocation;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
};

const inputClass =
  "w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-brand-orange/60";

function toLocalInput(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// datetime-local inputs give back a timezone-less wall-clock string (e.g.
// "2026-08-20T15:00") — new Date() parses that as the BROWSER's local time,
// so .toISOString() converts it to real UTC before it's sent. Without this,
// the backend (which runs in UTC) stored the admin's local clock reading as
// if it already were UTC — an admin anywhere ahead of UTC would create a
// banner that silently doesn't appear until real UTC time catches up to
// what they typed.
function toIsoFromLocalInput(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

function ImageDrop({
  label,
  required,
  preview,
  onFile,
  hint,
  onRemove,
}: {
  label: string;
  required?: boolean;
  preview: string | null;
  onFile: (file: File) => void;
  hint: string;
  onRemove?: () => void;
}) {
  const [dragOver, setDragOver] = useState(false);

  return (
    <div>
      <label className="mb-1.5 block text-sm text-white/70">
        {label}
        {required && <span className="text-red-400">*</span>}
      </label>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer.files?.[0];
          if (file) onFile(file);
        }}
        className={`flex min-h-[80px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-4 text-center transition-colors ${
          dragOver ? "border-brand-orange bg-brand-orange/5" : "border-white/10 hover:border-white/20"
        }`}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Aperçu" className="max-h-24 max-w-full rounded-lg object-contain ring-1 ring-white/10" />
        ) : (
          <UploadCloud className="h-6 w-6 text-white/30" />
        )}
        <p className="text-sm text-white/40">
          Faites glisser un fichier ou <span className="font-medium text-brand-blue">Parcourir</span>
        </p>
        <input
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
          }}
        />
      </label>
      <p className="mt-1 text-xs text-white/30">
        {hint}
        {preview && onRemove && (
          <>
            {" "}
            <button type="button" onClick={onRemove} className="text-red-400 hover:underline">
              Retirer
            </button>
          </>
        )}
      </p>
    </div>
  );
}

export function BannerForm({
  initial,
  existingImage,
  existingMobileImage,
  submitting,
  error,
  showAddAnother = false,
  submitLabel = "Créer",
  onCancel,
  onSubmit,
}: {
  initial?: Partial<BannerFormValues>;
  existingImage?: string | null;
  existingMobileImage?: string | null;
  submitting: boolean;
  error: string | null;
  showAddAnother?: boolean;
  submitLabel?: string;
  onCancel: () => void;
  onSubmit: (formData: FormData, addAnother: boolean) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [location, setLocation] = useState<BannerLocation>(initial?.location ?? "homepage");
  // Only the two hero carousels can draw the title over the image; every
  // other slot shows the creative as is.
  const [showOverlay, setShowOverlay] = useState(initial?.show_overlay ?? false);
  const [linkType, setLinkType] = useState<BannerLinkType>(initial?.link_type ?? "internal");
  const [linkUrl, setLinkUrl] = useState(initial?.link_url ?? "");
  const [productId, setProductId] = useState<number | null>(initial?.product_id ?? null);
  const [productName, setProductName] = useState(initial?.product_name ?? "");
  const [productSearch, setProductSearch] = useState("");
  const [productResults, setProductResults] = useState<ProductOption[]>([]);
  // Both optional: empty = shown right away / with no end.
  const [startsAt, setStartsAt] = useState(() => toLocalInput(initial?.starts_at ?? ""));
  const [endsAt, setEndsAt] = useState(() => toLocalInput(initial?.ends_at ?? ""));
  const [isActive, setIsActive] = useState(initial?.is_active ?? true);
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(existingImage ?? null);
  const [mobileImage, setMobileImage] = useState<File | null>(null);
  const [mobilePreview, setMobilePreview] = useState<string | null>(existingMobileImage ?? null);
  const [removeMobileImage, setRemoveMobileImage] = useState(false);

  const slot = bannerSlot(location);
  const visibleSlots = BANNER_SLOTS.filter((s) => !s.legacy || s.value === initial?.location);

  useEffect(() => {
    if (!productSearch) return;
    const timeout = setTimeout(() => {
      apiFetch<{ data: ProductOption[] }>(`/admin/products?q=${encodeURIComponent(productSearch)}&per_page=8`)
        .then((res) => setProductResults(res.data))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timeout);
  }, [productSearch]);


  function buildFormData(): FormData {
    const formData = new FormData();
    formData.set("title", title);
    formData.set("description", description);
    formData.set("show_overlay", slot?.overlay && showOverlay ? "1" : "0");
    formData.set("link_type", linkType);
    formData.set("link_url", linkType === "internal" || linkType === "external" ? linkUrl.trim() : "");
    formData.set("product_id", linkType === "product" && productId ? String(productId) : "");
    formData.set("location", location);
    // Sent even when empty, so clearing a date on edit removes it.
    formData.set("starts_at", startsAt ? toIsoFromLocalInput(startsAt) : "");
    formData.set("ends_at", endsAt ? toIsoFromLocalInput(endsAt) : "");
    formData.set("is_active", isActive ? "1" : "0");
    if (image) formData.set("image", image);
    if (mobileImage) formData.set("mobile_image", mobileImage);
    else if (removeMobileImage) formData.set("remove_mobile_image", "1");
    return formData;
  }

  function handleSubmit(e: React.FormEvent, addAnother: boolean) {
    e.preventDefault();
    onSubmit(buildFormData(), addAnother);
  }

  return (
    <form onSubmit={(e) => handleSubmit(e, false)} className="flex flex-col gap-6">
      <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-6">
        <h2 className="mb-5 text-sm font-semibold text-white/70">Détails de la bannière</h2>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm text-white/70">
              Titre<span className="text-red-400">*</span>
            </label>
            <input
              required
              minLength={3}
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Titre"
              className={inputClass}
            />
            <p className="mt-1 text-xs text-white/30">
              Entre 3 et 100 caractères. Sert de texte alternatif à l&apos;image (référencement, lecteurs d&apos;écran).
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-sm text-white/70">
              Emplacement<span className="text-red-400">*</span>
            </label>
            <select
              value={location}
              onChange={(e) => setLocation(e.target.value as BannerLocation)}
              className={inputClass}
            >
              {visibleSlots.map((s) => (
                <option key={s.value} value={s.value} className="bg-[#12141c]">
                  {s.label}
                </option>
              ))}
            </select>
            {slot && <p className="mt-1 text-xs text-white/30">{slot.where}</p>}
          </div>

          <ImageDrop
            label="Image"
            required={!existingImage}
            preview={preview}
            onFile={(file) => {
              setImage(file);
              setPreview(URL.createObjectURL(file));
            }}
            hint={`Taille conseillée : ${slot?.size ?? "—"}. JPG, PNG, WebP, AVIF ou GIF animé, 8 Mo maximum.`}
          />

          <ImageDrop
            label="Image pour téléphone (facultative)"
            preview={mobilePreview}
            onFile={(file) => {
              setMobileImage(file);
              setMobilePreview(URL.createObjectURL(file));
              setRemoveMobileImage(false);
            }}
            onRemove={() => {
              setMobileImage(null);
              setMobilePreview(null);
              setRemoveMobileImage(true);
            }}
            hint={`Remplace l'image sur les écrans de moins de 640 px${
              slot?.mobileSize ? ` (taille conseillée : ${slot.mobileSize})` : ""
            }. Sans elle, l'image principale est utilisée.`}
          />

          <div>
            <label className="mb-1.5 block text-sm text-white/70">
              Lien au clic<span className="text-red-400">*</span>
            </label>
            <select
              value={linkType}
              onChange={(e) => setLinkType(e.target.value as BannerLinkType)}
              className={inputClass}
            >
              <option value="internal" className="bg-[#12141c]">Page du site</option>
              <option value="product" className="bg-[#12141c]">Produit</option>
              <option value="external" className="bg-[#12141c]">Autre site (nouvel onglet)</option>
              <option value="none" className="bg-[#12141c]">Aucun lien (image seule)</option>
            </select>
            <p className="mt-1 text-xs text-white/30">Ce qui s&apos;ouvre quand on clique sur la bannière.</p>
          </div>

          {linkType === "internal" && (
            <div>
              <label className="mb-1.5 block text-sm text-white/70">
                Page<span className="text-red-400">*</span>
              </label>
              <input
                required
                pattern="[/#].*"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="/boutique"
                className={inputClass}
              />
              <p className="mt-1 text-xs text-white/30">
                Chemin d&apos;une page du site, par exemple /boutique, /categories/reseau-wifi, /aide, ou #nouveautes
                pour descendre à une section de l&apos;accueil.
              </p>
            </div>
          )}

          {linkType === "external" && (
            <div>
              <label className="mb-1.5 block text-sm text-white/70">
                Adresse du site<span className="text-red-400">*</span>
              </label>
              <input
                required
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://example.com"
                className={inputClass}
              />
              <p className="mt-1 text-xs text-white/30">Adresse complète commençant par http:// ou https://.</p>
            </div>
          )}

          {linkType === "product" && (
            <div className="relative">
              <label className="mb-1.5 block text-sm text-white/70">
                Produit<span className="text-red-400">*</span>
              </label>
              <input
                required={!productId}
                value={productId ? productName : productSearch}
                onChange={(e) => {
                  setProductId(null);
                  setProductSearch(e.target.value);
                }}
                placeholder="Rechercher un produit..."
                className={inputClass}
              />
              {!productId && productSearch && productResults.length > 0 && (
                <div className="absolute z-10 mt-1 w-full rounded-lg border border-white/10 bg-[#12141c] p-1.5 shadow-2xl">
                  {productResults.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setProductId(p.id);
                        setProductName(p.name);
                        setProductSearch("");
                        setProductResults([]);
                      }}
                      className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/5 hover:text-white"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {slot?.overlay && (
            <>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-sm text-white/70">Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder="Description optionnelle"
                  className={inputClass}
                />
                <p className="mt-1 text-xs text-white/30">
                  Facultative. Affichée seulement par les carrousels principaux quand le calque est activé.
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-sm text-white/70">Calque du site</label>
                <button
                  type="button"
                  onClick={() => setShowOverlay((v) => !v)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                    showOverlay ? "bg-brand-orange" : "bg-white/10"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                      showOverlay ? "translate-x-5" : "translate-x-0.5"
                    }`}
                  />
                </button>
                <p className="mt-1 text-xs text-white/30">
                  Désactivez si le visuel contient déjà son propre titre/bouton (le site n&apos;ajoutera alors ni voile
                  sombre ni texte par-dessus — juste l&apos;image, cliquable en entier).
                </p>
              </div>
            </>
          )}

          <div>
            <label className="mb-1.5 block text-sm text-white/70">
              Débute le
            </label>
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className={`${inputClass} [color-scheme:dark]`}
            />
            <p className="mt-1 text-xs text-white/30">Vide : visible tout de suite.</p>
          </div>

          <div>
            <label className="mb-1.5 block text-sm text-white/70">
              Se termine le
            </label>
            <input
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              className={`${inputClass} [color-scheme:dark]`}
            />
            <p className="mt-1 text-xs text-white/30">Vide : pas de date de fin.</p>
          </div>

          <div>
            <label className="mb-1.5 block text-sm text-white/70">Actif</label>
            <button
              type="button"
              onClick={() => setIsActive((v) => !v)}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                isActive ? "bg-brand-orange" : "bg-white/10"
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                  isActive ? "translate-x-5" : "translate-x-0.5"
                }`}
              />
            </button>
            <p className="mt-1 text-xs text-white/30">Activez cette option pour permettre l&apos;affichage de la bannière.</p>
          </div>
        </div>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-gradient-to-r from-brand-orange to-brand-orange-dark px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-brand-orange/20 disabled:opacity-50"
        >
          {submitting ? "..." : submitLabel}
        </button>
        {showAddAnother && (
          <button
            type="button"
            disabled={submitting}
            onClick={(e) => handleSubmit(e, true)}
            className="rounded-lg border border-white/10 px-5 py-2.5 text-sm font-medium text-white/70 hover:bg-white/5 disabled:opacity-50"
          >
            Créer & Ajouter un autre
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-white/10 px-5 py-2.5 text-sm font-medium text-white/60 hover:bg-white/5"
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
