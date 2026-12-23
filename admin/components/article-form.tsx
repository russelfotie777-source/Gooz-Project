"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ImageOff, Plus, Search, Trash2, UploadCloud, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { ARTICLE_TYPE_LABELS, type Article, type ArticleProduct, type ArticleType, type FaqItem } from "@/lib/articles";
import { MarkdownEditor } from "@/components/markdown-editor";

const inputClass =
  "w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-brand-orange/60";
const cardClass = "rounded-2xl border border-white/5 bg-white/[0.03] p-6";
const META_MAX = 160;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// <input type="datetime-local"> works in the browser's local time.
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function productThumb(product: ArticleProduct): string | null {
  const image = product.images?.find((img) => img.is_primary) ?? product.images?.[0];
  return image ? image.thumbnail_url ?? image.image_url : null;
}

function Label({ children, required = false, hint }: { children: React.ReactNode; required?: boolean; hint?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-3">
      <label className="block text-sm text-white/70">
        {children}
        {required && <span className="text-red-400">*</span>}
      </label>
      {hint && <span className="text-xs text-white/30">{hint}</span>}
    </div>
  );
}

function FaqEditor({ items, onChange }: { items: FaqItem[]; onChange: (items: FaqItem[]) => void }) {
  function update(index: number, patch: Partial<FaqItem>) {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  return (
    <div className="flex flex-col gap-4">
      {items.map((item, index) => (
        <div key={index} className="rounded-xl border border-white/10 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-white/40">Question {index + 1}</span>
            <button
              type="button"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
              aria-label={`Supprimer la question ${index + 1}`}
              title="Supprimer"
              className="rounded-md p-1 text-white/40 hover:bg-white/5 hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <input
            value={item.question}
            maxLength={500}
            onChange={(e) => update(index, { question: e.target.value })}
            placeholder="ex : Faut-il une connexion internet pour enregistrer ?"
            className={`${inputClass} mb-3`}
          />
          <textarea
            value={item.answer}
            maxLength={5000}
            rows={3}
            onChange={(e) => update(index, { answer: e.target.value })}
            placeholder="La réponse, en quelques phrases."
            className={inputClass}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...items, { question: "", answer: "" }])}
        className="flex items-center gap-2 self-start rounded-lg border border-white/10 px-3 py-2 text-sm text-white/80 hover:bg-white/5"
      >
        <Plus className="h-4 w-4" />
        Ajouter une question
      </button>
    </div>
  );
}

function ProductPicker({ selected, onChange }: { selected: ArticleProduct[]; onChange: (items: ArticleProduct[]) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ArticleProduct[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const search = query.trim();
    // Shorter: the results list isn't shown at all.
    if (search.length < 2) return;
    const timeout = setTimeout(() => {
      setSearching(true);
      // The storefront's own search: only products shoppers can see.
      apiFetch<{ data: ArticleProduct[] }>(`/products?q=${encodeURIComponent(search)}&per_page=8`)
        .then((res) => setResults(res.data))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(timeout);
  }, [query]);

  function move(index: number, delta: number) {
    const next = [...selected];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher un produit par nom ou référence"
          className={`${inputClass} pl-10`}
        />
        {query.trim().length >= 2 && (
          <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-white/10 bg-[#12141c] p-1.5 shadow-2xl">
            {searching && <p className="px-3 py-2 text-sm text-white/40">Recherche…</p>}
            {!searching && results.length === 0 && <p className="px-3 py-2 text-sm text-white/40">Aucun produit trouvé.</p>}
            {results.map((product) => {
              const already = selected.some((item) => item.id === product.id);
              return (
                <button
                  key={product.id}
                  type="button"
                  disabled={already}
                  onClick={() => {
                    onChange([...selected, product]);
                    setQuery("");
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/80 hover:bg-white/5 disabled:opacity-40"
                >
                  <Thumb product={product} />
                  <span className="flex-1">{product.name}</span>
                  <span className="font-mono text-xs text-white/40">{already ? "ajouté" : product.reference}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {selected.length === 0 ? (
        <p className="text-sm text-white/30">Aucun produit lié.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {selected.map((product, index) => (
            <li key={product.id} className="flex items-center gap-3 rounded-lg border border-white/10 px-3 py-2">
              <Thumb product={product} />
              <span className="flex-1 text-sm text-white">{product.name}</span>
              <button
                type="button"
                onClick={() => move(index, -1)}
                disabled={index === 0}
                aria-label="Monter"
                title="Monter"
                className="rounded-md p-1 text-white/40 hover:bg-white/5 hover:text-white disabled:opacity-20"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => move(index, 1)}
                disabled={index === selected.length - 1}
                aria-label="Descendre"
                title="Descendre"
                className="rounded-md p-1 text-white/40 hover:bg-white/5 hover:text-white disabled:opacity-20"
              >
                <ArrowDown className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onChange(selected.filter((item) => item.id !== product.id))}
                aria-label={`Retirer ${product.name}`}
                title="Retirer"
                className="rounded-md p-1 text-white/40 hover:bg-white/5 hover:text-red-400"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Thumb({ product }: { product: ArticleProduct }) {
  const src = productThumb(product);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="h-9 w-9 shrink-0 rounded-md bg-white object-contain" />
  ) : (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white/5 text-white/20">
      <ImageOff className="h-4 w-4" />
    </span>
  );
}

export function ArticleForm({
  initial,
  submitting,
  error,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  initial?: Article;
  submitting: boolean;
  error: string | null;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (formData: FormData) => void;
}) {
  const [type, setType] = useState<ArticleType>(initial?.type ?? "conseil");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [slug, setSlug] = useState(initial?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(initial?.slug));
  const [excerpt, setExcerpt] = useState(initial?.excerpt ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [metaDescription, setMetaDescription] = useState(initial?.meta_description ?? "");
  const [faq, setFaq] = useState<FaqItem[]>(initial?.faq ?? []);
  const [products, setProducts] = useState<ArticleProduct[]>(initial?.products ?? []);
  const [titleEn, setTitleEn] = useState(initial?.title_en ?? "");
  const [excerptEn, setExcerptEn] = useState(initial?.excerpt_en ?? "");
  const [contentEn, setContentEn] = useState(initial?.content_en ?? "");
  const [metaDescriptionEn, setMetaDescriptionEn] = useState(initial?.meta_description_en ?? "");
  const [faqEn, setFaqEn] = useState<FaqItem[]>(initial?.faq_en ?? []);
  const [isPublished, setIsPublished] = useState(initial?.is_published ?? false);
  const [publishedAt, setPublishedAt] = useState(toLocalInput(initial?.published_at));
  const [cover, setCover] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(initial?.cover_image ?? null);
  const [removeCover, setRemoveCover] = useState(false);

  function handleTitleChange(value: string) {
    setTitle(value);
    if (!slugTouched) setSlug(slugify(value));
  }

  function handleCover(file: File | undefined | null) {
    if (!file) return;
    setCover(file);
    setRemoveCover(false);
    setCoverPreview(URL.createObjectURL(file));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const formData = new FormData();
    formData.set("type", type);
    formData.set("title", title.trim());
    formData.set("slug", slug || slugify(title));
    formData.set("content", content);
    // Always sent, even empty: clearing a field removes its text.
    formData.set("excerpt", excerpt.trim());
    formData.set("meta_description", metaDescription.trim());
    formData.set("title_en", titleEn.trim());
    formData.set("excerpt_en", excerptEn.trim());
    formData.set("content_en", contentEn);
    formData.set("meta_description_en", metaDescriptionEn.trim());
    formData.set("faq", JSON.stringify(faq));
    formData.set("faq_en", JSON.stringify(faqEn));
    formData.set("product_ids", JSON.stringify(products.map((product) => product.id)));
    formData.set("is_published", isPublished ? "1" : "0");
    formData.set("published_at", publishedAt ? new Date(publishedAt).toISOString() : "");
    if (cover) formData.set("cover_image", cover);
    if (removeCover) formData.set("remove_cover_image", "1");
    onSubmit(formData);
  }

  const scheduled = isPublished && publishedAt && new Date(publishedAt) > new Date();

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <div className={cardClass}>
        <h2 className="mb-5 text-sm font-semibold text-white/70">Article</h2>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label required hint={`${title.length}/255`}>Titre</Label>
            <input
              required
              maxLength={255}
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="ex : Comment choisir son routeur WiFi"
              className={inputClass}
            />
          </div>

          <div>
            <Label required>Slug (adresse de la page)</Label>
            <input
              required
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(slugify(e.target.value));
              }}
              className={`${inputClass} font-mono`}
            />
            <p className="mt-1 text-xs text-white/30">/blog/{slug || "…"}</p>
          </div>

          <div>
            <Label required>Type</Label>
            <select value={type} onChange={(e) => setType(e.target.value as ArticleType)} className={inputClass}>
              {(Object.keys(ARTICLE_TYPE_LABELS) as ArticleType[]).map((item) => (
                <option key={item} value={item} className="bg-[#12141c]">
                  {ARTICLE_TYPE_LABELS[item]}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <Label hint={`${excerpt.length}/1000`}>Résumé</Label>
            <textarea
              value={excerpt}
              maxLength={1000}
              rows={2}
              onChange={(e) => setExcerpt(e.target.value)}
              placeholder="1 à 2 phrases, affichées sur la carte de l'article et en haut de la page."
              className={inputClass}
            />
          </div>

          <div className="sm:col-span-2">
            <Label>Image de couverture</Label>
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleCover(e.dataTransfer.files?.[0]);
              }}
              className="flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/10 px-6 py-6 text-center hover:border-white/20"
            >
              {coverPreview && !removeCover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={coverPreview} alt="Aperçu" className="aspect-[1200/630] w-full max-w-md rounded-lg object-cover" />
              ) : (
                <UploadCloud className="h-6 w-6 text-white/30" />
              )}
              <p className="text-sm text-white/40">
                Format paysage conseillé (1200 × 630). Faites glisser ou{" "}
                <span className="font-medium text-brand-blue">Parcourir</span>
              </p>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleCover(e.target.files?.[0])} />
            </label>
            {coverPreview && !removeCover && (
              <button
                type="button"
                onClick={() => {
                  setCover(null);
                  setRemoveCover(Boolean(initial?.cover_image));
                  setCoverPreview(null);
                }}
                className="mt-2 text-xs text-red-400 hover:underline"
              >
                Retirer l&apos;image
              </button>
            )}
          </div>
        </div>
      </div>

      <div className={cardClass}>
        <h2 className="mb-1 text-sm font-semibold text-white/70">
          Contenu<span className="text-red-400">*</span>
        </h2>
        <p className="mb-4 text-xs text-white/40">
          Utilisez les boutons pour mettre en forme : un « Titre de section » par grande partie (un sommaire
          s&apos;affiche à partir de 3), des listes, un encadré astuce, des liens vers vos pages produits ou
          catégories. Laissez une ligne vide entre deux paragraphes.
        </p>
        <MarkdownEditor
          value={content}
          onChange={setContent}
          placeholder={"## Première partie\n\nVotre texte…"}
        />
      </div>

      <div className={cardClass}>
        <h2 className="mb-1 text-sm font-semibold text-white/70">Questions fréquentes (FAQ)</h2>
        <p className="mb-4 text-xs text-white/40">
          Affichées à la fin de l&apos;article et envoyées à Google, qui peut les montrer directement dans ses
          résultats. Écrivez les questions comme vos clients les posent.
        </p>
        <FaqEditor items={faq} onChange={setFaq} />
      </div>

      <div className={cardClass}>
        <h2 className="mb-1 text-sm font-semibold text-white/70">Produits recommandés</h2>
        <p className="mb-4 text-xs text-white/40">
          Affichés sous l&apos;article, dans cet ordre. Seuls les produits visibles sur le site apparaissent.
        </p>
        <ProductPicker selected={products} onChange={setProducts} />
      </div>

      <div className={cardClass}>
        <h2 className="mb-1 text-sm font-semibold text-white/70">Référencement</h2>
        <p className="mb-4 text-xs text-white/40">
          Le texte que Google affiche sous le titre. Vide : le résumé, sinon le début de l&apos;article.
        </p>
        <Label hint={`${metaDescription.length}/${META_MAX} conseillés`}>Description pour Google</Label>
        <textarea
          value={metaDescription}
          maxLength={320}
          rows={2}
          onChange={(e) => setMetaDescription(e.target.value)}
          className={inputClass}
        />
      </div>

      <div className={cardClass}>
        <h2 className="mb-1 text-sm font-semibold text-white/70">Version anglaise</h2>
        <p className="mb-5 text-xs text-white/40">
          La page anglaise affiche l&apos;anglais dès que le titre et le contenu anglais sont remplis. Sinon
          elle montre le texte français, n&apos;est pas proposée à Google en anglais et sort du sitemap anglais.
        </p>
        <div className="flex flex-col gap-5">
          <div>
            <Label>Titre (EN)</Label>
            <input value={titleEn} maxLength={255} onChange={(e) => setTitleEn(e.target.value)} className={inputClass} />
          </div>
          <div>
            <Label>Résumé (EN)</Label>
            <textarea value={excerptEn} maxLength={1000} rows={2} onChange={(e) => setExcerptEn(e.target.value)} className={inputClass} />
          </div>
          <div>
            <Label>Contenu (EN)</Label>
            <MarkdownEditor value={contentEn} onChange={setContentEn} rows={12} />
          </div>
          <div>
            <Label hint={`${metaDescriptionEn.length}/${META_MAX} conseillés`}>Description pour Google (EN)</Label>
            <textarea
              value={metaDescriptionEn}
              maxLength={320}
              rows={2}
              onChange={(e) => setMetaDescriptionEn(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <Label>FAQ (EN)</Label>
            <FaqEditor items={faqEn} onChange={setFaqEn} />
          </div>
        </div>
      </div>

      <div className={cardClass}>
        <h2 className="mb-5 text-sm font-semibold text-white/70">Publication</h2>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm text-white/70">Publié</p>
              <p className="text-xs text-white/30">Désactivé : brouillon, visible seulement ici.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPublished}
              aria-label="Publié"
              onClick={() => setIsPublished((v) => !v)}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${isPublished ? "bg-brand-orange" : "bg-white/10"}`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${isPublished ? "translate-x-5" : "translate-x-0.5"}`}
              />
            </button>
          </div>
          <div>
            <Label>Date de publication</Label>
            <input
              type="datetime-local"
              value={publishedAt}
              onChange={(e) => setPublishedAt(e.target.value)}
              className={`${inputClass} [color-scheme:dark]`}
            />
            <p className="mt-1 text-xs text-white/30">
              {scheduled
                ? "Programmé : l'article apparaîtra sur le site à cette date."
                : "Vide : la date du jour au moment de la publication."}
            </p>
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
