import type { Locale } from "@/lib/i18n/config";
import type { ArticleType } from "@/lib/types";

export const ARTICLE_TYPES: readonly ArticleType[] = ["conseil", "guide", "actualite"];

export function isArticleType(value: string | undefined): value is ArticleType {
  return ARTICLE_TYPES.includes(value as ArticleType);
}

export function formatArticleDate(iso: string, lang: Locale): string {
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Douala",
  }).format(new Date(iso));
}

/** The listing's URL for a type and page — also its canonical (each filter
 *  and page is its own indexable page). */
export function blogListPath(type: ArticleType | null, page: number): string {
  const query = new URLSearchParams();
  if (type) query.set("type", type);
  if (page > 1) query.set("page", String(page));
  const qs = query.toString();
  return qs ? `blog?${qs}` : "blog";
}
