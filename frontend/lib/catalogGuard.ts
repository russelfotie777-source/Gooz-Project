import { findCollection } from "./collections";
import { locales } from "./i18n/config";
import { productPath } from "./productUrl";

/**
 * Real HTTP status codes for catalogue URLs (products, brands, categories,
 * collections, blog articles), decided in proxy.ts before the page renders.
 *
 * The pages themselves can't do it: app/[lang]/loading.tsx starts streaming
 * its spinner as soon as a page awaits anything, which commits the response
 * to 200 OK. After that, notFound() can only add a noindex tag, and
 * permanentRedirect() only redirects in the browser (see Next's
 * streaming.md, "The HTTP contract"). Google then reports removed products
 * as "Excluded by noindex" instead of dropping them as 404s, and sees no
 * real 308 from "/products/42" to "/products/42-the-name".
 *
 * The pages keep their own notFound()/permanentRedirect(): they still cover
 * in-app navigations, which this check skips (see isPageLoad in proxy.ts),
 * and the case where this check couldn't reach the backend.
 */

export type CatalogDecision =
  | { kind: "pass" }
  | { kind: "notFound"; lang: string }
  | { kind: "redirect"; path: string };

/** What the backend says about a product id: its URL parts, "missing", or "unknown" (couldn't tell). */
export type ProductLookup = { id: number; slug?: string } | "missing" | "unknown";

export type CatalogLookups = {
  product: (id: number) => Promise<ProductLookup>;
  /** Every brand slug, or null when the list couldn't be loaded. */
  brandSlugs: () => Promise<string[] | null>;
  /** Every category slug, or null when the list couldn't be loaded. */
  categorySlugs: () => Promise<string[] | null>;
  /** Whether a blog article is published under this slug. */
  article: (slug: string) => Promise<ArticleLookup>;
};

export type ArticleLookup = "found" | "missing" | "unknown";

/** The route proxy.ts rewrites to, with a 404 status, for a URL decided "notFound". */
export const NOT_FOUND_SEGMENT = "introuvable";

const LOCALE_PATTERN = locales.join("|");
const PRODUCT_PATH = new RegExp(`^/(${LOCALE_PATTERN})/products/([^/]+)$`);
const BRAND_PATH = new RegExp(`^/(${LOCALE_PATTERN})/marques/([^/]+)$`);
const CATEGORY_PATH = new RegExp(`^/(${LOCALE_PATTERN})/categories/([^/]+)$`);
const COLLECTION_PATH = new RegExp(`^/(${LOCALE_PATTERN})/collections/([^/]+)$`);
const ARTICLE_PATH = new RegExp(`^/(${LOCALE_PATTERN})/blog/([^/]+)$`);
const NOT_FOUND_PATH = new RegExp(`^/(${LOCALE_PATTERN})/${NOT_FOUND_SEGMENT}$`);

// A malformed escape ("%E0") makes decodeURIComponent throw: compare the raw
// segment then, same as the product page does.
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Decides a catalogue URL's fate. Anything the lookups can't settle
 * (backend down, slow, unexpected answer) is "pass": the page renders as
 * before rather than a real product ever being served as a 404.
 *
 * @param pathname the request's path, still percent-encoded
 * @param search the request's query string ("" or "?..."), kept on redirects
 */
export async function decideCatalogPath(
  pathname: string,
  search: string,
  lookups: CatalogLookups
): Promise<CatalogDecision> {
  const notFoundPage = NOT_FOUND_PATH.exec(pathname);
  if (notFoundPage) return { kind: "notFound", lang: notFoundPage[1] };

  const product = PRODUCT_PATH.exec(pathname);
  if (product) {
    const [, lang, segment] = product;
    // Same parsing as the product page: the id leads, the slug after it is
    // cosmetic ("42", "42-old-name" and "42-current-name" all mean 42).
    const id = parseInt(segment, 10);
    if (Number.isNaN(id)) return { kind: "notFound", lang };

    const found = await lookups.product(id);
    if (found === "missing") return { kind: "notFound", lang };
    if (found === "unknown") return { kind: "pass" };

    const canonical = productPath(found);
    if (safeDecode(segment) === canonical.replace(/^\/products\//, "")) return { kind: "pass" };
    return { kind: "redirect", path: `/${lang}${canonical}${search}` };
  }

  const brand = BRAND_PATH.exec(pathname);
  if (brand) return slugDecision(brand[1], safeDecode(brand[2]), await lookups.brandSlugs());

  const category = CATEGORY_PATH.exec(pathname);
  if (category) return slugDecision(category[1], safeDecode(category[2]), await lookups.categorySlugs());

  // Fixed in code (lib/collections.ts): no backend call needed. Not done
  // with dynamicParams = false on the page, which 404s too but logs an
  // internal NoFallbackError for every unknown slug.
  const collection = COLLECTION_PATH.exec(pathname);
  if (collection && !findCollection(safeDecode(collection[2]))) return { kind: "notFound", lang: collection[1] };

  // Blog articles: drafts, deleted articles and typos. Looked up one by one
  // (the listing is paginated, a slug list could miss the older ones).
  const article = ARTICLE_PATH.exec(pathname);
  if (article) {
    const found = await lookups.article(safeDecode(article[2]));
    if (found === "missing") return { kind: "notFound", lang: article[1] };
  }

  return { kind: "pass" };
}

function slugDecision(lang: string, slug: string, slugs: string[] | null): CatalogDecision {
  if (slugs === null || slugs.includes(slug)) return { kind: "pass" };
  return { kind: "notFound", lang };
}

// ---------------------------------------------------------------------------
// Backend lookups, as proxy.ts uses them.

// Same server-side API base as lib/api.ts (straight to the backend, not
// through the public URL).
const API_BASE_URL = process.env.INTERNAL_API_URL ?? "http://127.0.0.1:8001/api/v1";

// A slow backend must not hold the page up: past this, "unknown" and the
// page renders as before.
const LOOKUP_TIMEOUT_MS = 3000;

// Same freshness as the pages' own fetches (lib/api.ts, revalidate: 60). An
// in-memory cache because proxy.ts's fetch isn't the pages' data cache, and
// a crawler going through the catalogue shouldn't cost a backend call per
// URL. Only definite answers are cached, never a failure.
//
// Stale-while-revalidate: past its 60 s an answer is still used right away
// while a fresh one loads in the background — the request that finds it
// expired no longer waits for the backend (the brand and category lists,
// the product index). Only a key never seen before waits for its first
// load, and concurrent requests for it share that one load.
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 2000;

export function createLookupCache(now: () => number = Date.now) {
  const entries = new Map<string, { expires: number; value: unknown }>();
  const loading = new Map<string, Promise<unknown>>();

  function load<T>(key: string, loader: () => Promise<T>, isDefinite: (value: T) => boolean): Promise<T> {
    const pending = loading.get(key);
    if (pending) return pending as Promise<T>;

    const promise = loader()
      .then((value) => {
        if (isDefinite(value)) {
          if (!entries.has(key) && entries.size >= CACHE_MAX_ENTRIES) {
            entries.delete(entries.keys().next().value as string);
          }
          entries.set(key, { expires: now() + CACHE_TTL_MS, value });
        }
        return value;
      })
      .finally(() => loading.delete(key));
    loading.set(key, promise);
    return promise;
  }

  return async function cached<T>(key: string, loader: () => Promise<T>, isDefinite: (value: T) => boolean): Promise<T> {
    const hit = entries.get(key);
    if (hit) {
      // A failed refresh keeps the last good answer (never cached itself).
      if (hit.expires <= now()) void load(key, loader, isDefinite).catch(() => {});
      return hit.value as T;
    }
    return load(key, loader, isDefinite);
  };
}

const cached = createLookupCache();

// Every visible product's slug, by id, in one request (/products/slugs):
// a product URL is then checked in memory, instead of one API call per
// product page on its first visit. A product the list doesn't know (added
// in the last minute, or really gone) still gets the one-by-one lookup.
async function fetchProductIndex(): Promise<Map<number, string> | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/products/slugs`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const { data } = (await res.json()) as { data?: { id?: unknown; slug?: unknown }[] };
    if (!Array.isArray(data)) return null;
    const index = new Map<number, string>();
    for (const item of data) {
      if (typeof item.id === "number" && typeof item.slug === "string") index.set(item.id, item.slug);
    }
    return index;
  } catch {
    return null;
  }
}

export async function productFromIndex(
  id: number,
  index: () => Promise<Map<number, string> | null>,
  single: (id: number) => Promise<ProductLookup>
): Promise<ProductLookup> {
  const slug = (await index())?.get(id);
  return slug ? { id, slug } : single(id);
}

async function fetchProduct(id: number): Promise<ProductLookup> {
  try {
    const res = await fetch(`${API_BASE_URL}/products/${id}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      cache: "no-store",
    });
    if (res.status === 404) return "missing";
    if (!res.ok) return "unknown";
    const { data } = (await res.json()) as { data?: { id?: unknown; slug?: unknown } };
    if (typeof data?.id !== "number") return "unknown";
    return { id: data.id, slug: typeof data.slug === "string" && data.slug ? data.slug : undefined };
  } catch {
    return "unknown";
  }
}

async function fetchSlugs(path: string): Promise<string[] | null> {
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const { data } = (await res.json()) as { data?: { slug?: unknown }[] };
    if (!Array.isArray(data)) return null;
    return data.map((item) => item.slug).filter((slug): slug is string => typeof slug === "string");
  } catch {
    return null;
  }
}

async function fetchArticle(slug: string): Promise<ArticleLookup> {
  try {
    const res = await fetch(`${API_BASE_URL}/articles/${encodeURIComponent(slug)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      cache: "no-store",
    });
    if (res.status === 404) return "missing";
    return res.ok ? "found" : "unknown";
  } catch {
    return "unknown";
  }
}

export const backendCatalogLookups: CatalogLookups = {
  product: (id) =>
    productFromIndex(
      id,
      () => cached("product-index", fetchProductIndex, (value) => value !== null),
      (missingId) => cached(`product:${missingId}`, () => fetchProduct(missingId), (value) => value !== "unknown")
    ),
  brandSlugs: () => cached("brands", () => fetchSlugs("/brands"), (value) => value !== null),
  categorySlugs: () => cached("categories", () => fetchSlugs("/categories"), (value) => value !== null),
  article: (slug) => cached(`article:${slug}`, () => fetchArticle(slug), (value) => value !== "unknown"),
};
