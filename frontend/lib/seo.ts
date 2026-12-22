import type { Metadata } from "next";
import { defaultLocale, locales, type Locale } from "./i18n/config";

// path has no leading slash and no locale prefix, e.g. "" (home),
// "categories/tv", "products/42-iphone". Centralizes the /{lang}/{path}
// shape so every generateMetadata builds identical canonical/hreflang URLs.
export function localizedPath(lang: Locale, path: string): string {
  return path ? `/${lang}/${path}` : `/${lang}`;
}

// x-default tells search engines which version to show a visitor whose
// language matches none of the listed ones — French, the site's default
// locale (same fallback proxy.ts uses for a bare "/").
// `available` = languages the page really exists in (lib/localize.ts): a
// product not translated yet only lists French.
export function hreflangAlternates(path: string, available: readonly Locale[] = locales): Record<string, string> {
  return {
    ...Object.fromEntries(available.map((locale) => [locale, localizedPath(locale, path)])),
    "x-default": localizedPath(defaultLocale, path),
  };
}

// A language the page doesn't exist in yet (an English URL of a product
// not translated: same French content) points its canonical at the French
// page, so only that one gets indexed.
export function canonicalLocale(lang: Locale, available: readonly Locale[] = locales): Locale {
  return available.includes(lang) ? lang : defaultLocale;
}

export function canonicalAlternates(lang: Locale, path: string, available: readonly Locale[] = locales) {
  return {
    canonical: localizedPath(canonicalLocale(lang, available), path),
    languages: hreflangAlternates(path, available),
  };
}

// Page 1 keeps the bare path (one canonical URL, never "?page=1"); every
// later page is its own canonical URL — pointing page 2+ at page 1 would
// tell search engines to ignore the products only listed there.
export function paginatedPath(path: string, page: number): string {
  return page > 1 ? `${path}?page=${page}` : path;
}

// Account/session pages: nothing publicly indexable, and most require a
// login a crawler doesn't have. Not blocked in robots.txt on purpose (see
// app/robots.ts): crawlers must be able to fetch the page to see this.
export const NOINDEX = { index: false, follow: false } as const;

export const SITE_NAME = "Shopitech";

const OG_LOCALES: Record<Locale, string> = { fr: "fr_FR", en: "en_US" };

const OG_IMAGE_ALT: Record<Locale, string> = {
  fr: "Shopitech : réseau, vidéosurveillance et informatique au Cameroun",
  en: "Shopitech: networking, CCTV and computer equipment in Cameroon",
};

// Fallback share image (1200x630, the size WhatsApp/Facebook/X expect for a
// large preview) for every page without a photo of its own. Static files in
// public/og/, one per language — their text matches seo.homeTitle and the
// delivery/payment facts in lib/legal/*: regenerate them if those change.
export function defaultOgImage(lang: Locale) {
  return { url: `/og/og-shopitech-${lang}.png`, width: 1200, height: 630, alt: OG_IMAGE_ALT[lang] };
}

export interface ShareImage {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

// Next.js merges metadata shallowly: a page that sets `openGraph` at all
// replaces the layout's whole openGraph object, it doesn't extend it. That's
// how product/category/brand pages used to lose og:site_name, og:url,
// og:locale and the fallback image (and categories/brands without an image
// lost every og:* tag). So every page builds the full object here.
// images: "file" = the route has its own opengraph-image file (see
// products/[id]/opengraph-image.tsx). The images key is then left out
// entirely: in practice an explicit openGraph.images set here wins over the
// generated file, despite what the docs suggest.
export function openGraphFor(
  lang: Locale,
  path: string,
  opts: {
    title?: string;
    description?: string;
    images?: ShareImage[] | "file";
    available?: readonly Locale[];
  } = {}
) {
  const available = opts.available ?? locales;
  const ogLang = canonicalLocale(lang, available);
  const images =
    opts.images === "file"
      ? {}
      : { images: opts.images && opts.images.length > 0 ? opts.images : [defaultOgImage(lang)] };

  return {
    siteName: SITE_NAME,
    type: "website" as const,
    locale: OG_LOCALES[ogLang],
    alternateLocale: available.filter((locale) => locale !== ogLang).map((locale) => OG_LOCALES[locale]),
    url: localizedPath(ogLang, path),
    title: opts.title,
    description: opts.description,
    ...images,
  };
}

interface PageMetadataInput {
  lang: Locale;
  /** Same shape as localizedPath's path; may carry "?page=N" (see paginatedPath). */
  path: string;
  /** Plain string: filled into the layout's "%s — Shopitech" template. */
  title: string | { absolute: string };
  description: string;
  images?: ShareImage[] | "file";
  robots?: Metadata["robots"];
  /** Languages the page really exists in (default: all) — see lib/localize.ts. */
  available?: readonly Locale[];
}

// One call per indexable page: title, description, canonical + hreflang and
// a complete openGraph, always consistent with each other.
export function pageMetadata({ lang, path, title, description, images, robots, available }: PageMetadataInput): Metadata {
  const plainTitle = typeof title === "string" ? title : title.absolute;

  return {
    title,
    description,
    alternates: canonicalAlternates(lang, path, available),
    openGraph: openGraphFor(lang, path, { title: plainTitle, description, images, available }),
    ...(robots ? { robots } : {}),
  };
}

// Google cuts meta descriptions around 155-160 characters; product
// descriptions come straight from the back office and can be long, or hold
// line breaks. Cuts on a word boundary and adds an ellipsis.
export function metaDescription(text: string, max = 160): string {
  const flat = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}
