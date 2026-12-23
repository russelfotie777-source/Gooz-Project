// Blog articles (Gestion de contenu > Blog) — see backend Admin\ArticleController.

export type ArticleType = "conseil" | "guide" | "actualite";

export const ARTICLE_TYPE_LABELS: Record<ArticleType, string> = {
  conseil: "Astuce",
  guide: "Guide d'achat",
  actualite: "Actualité",
};

export type FaqItem = { question: string; answer: string };

export type ArticleProduct = {
  id: number;
  name: string;
  reference: string;
  images?: { image_url: string; thumbnail_url: string | null; is_primary: boolean }[];
};

export type Article = {
  id: number;
  type: ArticleType;
  title: string;
  title_en: string | null;
  slug: string;
  excerpt: string | null;
  excerpt_en: string | null;
  meta_description: string | null;
  meta_description_en: string | null;
  cover_image: string | null;
  is_translated: boolean;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  content?: string;
  content_en?: string | null;
  faq?: FaqItem[];
  faq_en?: FaqItem[];
  products?: ArticleProduct[];
};

// The storefront the "Voir sur le site" links open. NEXT_PUBLIC_STOREFRONT_URL
// overrides it (local tests, beta).
export const STOREFRONT_URL = (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "https://shopitech.cm").replace(/\/$/, "");

export function articleUrl(slug: string): string {
  return `${STOREFRONT_URL}/fr/blog/${slug}`;
}

/** Live on the storefront: published, and its date reached. */
export function isLive(article: Pick<Article, "is_published" | "published_at">): boolean {
  return article.is_published && article.published_at !== null && new Date(article.published_at) <= new Date();
}
