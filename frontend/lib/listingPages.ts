import { isArticleType } from "@/components/BlogPage/blogFormat";
import { locales } from "./i18n/config";

// Category and brand listings are static pages (ISR): page 1 at their
// public address, page 2+ at an internal one — /categories/<slug>/p/2 —
// that ?page=2 is rewritten to by proxy.ts. Same for the blog listing's
// filters: /blog?type=guide&page=2 is answered by /blog/f/guide/2. The public URL, its canonical
// and its links all keep ?page=N; only the page that answers changes. A
// direct visit to the internal address is sent back to the public one, so
// only one URL per page ever gets indexed. (Reading ?page= in the page
// itself made every visit a full server render.)

const LOCALES = locales.join("|");
const LISTING_PATH = new RegExp(`^/(${LOCALES})/(categories|marques)/([^/]+)$`);
const INTERNAL_PAGE_PATH = new RegExp(`^/(${LOCALES})/(categories|marques)/([^/]+)/p/([^/]+)$`);
const BLOG_PATH = new RegExp(`^/(${LOCALES})/blog$`);
const INTERNAL_BLOG_PATH = new RegExp(`^/(${LOCALES})/blog/f/([^/]+)/([^/]+)$`);

/** The internal blog route's type segment when the listing isn't filtered. */
export const ALL_ARTICLE_TYPES = "all";

function pageNumber(value: string | null): number | null {
  const page = Number(value);
  return Number.isInteger(page) && page >= 2 ? page : null;
}

function withQuery(pathname: string, query: URLSearchParams): string {
  const search = query.toString();
  return search ? `${pathname}?${search}` : pathname;
}

/** Where proxy.ts rewrites a listing's ?page=N (N ≥ 2) — or the blog's ?type= — to; null when it's not one. */
export function listingPageRewrite(pathname: string, search: string): string | null {
  const blog = BLOG_PATH.exec(pathname);
  if (blog) return blogRewrite(blog[1], new URLSearchParams(search));

  if (!LISTING_PATH.test(pathname)) return null;
  const query = new URLSearchParams(search);
  const page = pageNumber(query.get("page"));
  if (!page) return null;
  query.delete("page");
  return withQuery(`${pathname}/p/${page}`, query);
}

// An unknown type shows the whole blog, as it always did.
function blogRewrite(lang: string, query: URLSearchParams): string | null {
  const rawType = query.get("type") ?? undefined;
  const type = isArticleType(rawType) ? rawType : null;
  const page = pageNumber(query.get("page")) ?? 1;
  if (!type && page === 1) return null;
  query.delete("type");
  query.delete("page");
  return withQuery(`/${lang}/blog/f/${type ?? ALL_ARTICLE_TYPES}/${page}`, query);
}

/** The public address of an internal listing page (for a 308); null when it's not one. */
export function publicListingUrl(pathname: string, search: string): string | null {
  const blog = INTERNAL_BLOG_PATH.exec(pathname);
  if (blog) {
    const [, lang, rawType, rawPage] = blog;
    const query = new URLSearchParams(search);
    query.delete("type");
    query.delete("page");
    if (isArticleType(rawType)) query.set("type", rawType);
    const page = pageNumber(rawPage);
    if (page) query.set("page", String(page));
    return withQuery(`/${lang}/blog`, query);
  }

  const match = INTERNAL_PAGE_PATH.exec(pathname);
  if (!match) return null;
  const [, lang, kind, slug, rawPage] = match;
  const query = new URLSearchParams(search);
  const page = pageNumber(rawPage);
  if (page) query.set("page", String(page));
  else query.delete("page");
  return withQuery(`/${lang}/${kind}/${slug}`, query);
}
