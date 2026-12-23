import { defaultLocale, locales, type Locale } from "./i18n/config";
import type { Article, ArticleSummary, Category, Product } from "./types";

// Product and category texts come from the back office in French, with an
// optional English version (name_en, description_en...). These helpers pick
// the one matching the page language, falling back to French field by field
// when the English one is empty, so a half-translated product still shows
// every section. Idempotent: localizing an already localized object changes
// nothing, since the *_en fields are kept as they are.

function filled(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** Name of anything with a French `name` and an optional `name_en`. */
export function localizedName(entity: { name: string; name_en?: string | null }, lang: Locale): string {
  return lang === "en" && filled(entity.name_en) ? entity.name_en : entity.name;
}

export function localizeCategory<T extends Category>(category: T, lang: Locale): T {
  if (lang !== "en") return category;
  return { ...category, name: localizedName(category, lang) };
}

export function localizeProduct<T extends Product>(product: T, lang: Locale): T {
  if (lang !== "en") return product;

  const descriptionTranslated = filled(product.description_en);

  return {
    ...product,
    name: localizedName(product, lang),
    description: descriptionTranslated ? product.description_en! : product.description,
    // The French summary must not end up as the meta description of an
    // English page whose body is translated: null lets the page fall back
    // to the English description instead.
    meta_description: filled(product.meta_description_en)
      ? product.meta_description_en
      : descriptionTranslated
        ? null
        : product.meta_description,
    specifications:
      product.specifications_en && product.specifications_en.length > 0
        ? product.specifications_en
        : product.specifications,
    product_details: filled(product.product_details_en) ? product.product_details_en : product.product_details,
    more_info: filled(product.more_info_en) ? product.more_info_en : product.more_info,
    categories: product.categories?.map((category) => localizeCategory(category, lang)),
  };
}

// A page counts as translated once its title and main text exist in
// English. Until then the English URL still works (same French content), but
// declares the French page as canonical and is left out of hreflang and the
// sitemap: search engines shouldn't index a French page labelled English.
export function isProductTranslated(product: Product): boolean {
  return filled(product.name_en) && filled(product.description_en);
}

export function isCategoryTranslated(category: Category): boolean {
  return filled(category.name_en);
}

/** Languages a page really exists in — French (the source) always. */
export function availableLocales(translated: boolean): Locale[] {
  return translated ? [...locales] : [defaultLocale];
}

// Blog articles (app/[lang]/blog): same rule as products — the English page
// shows English text once the title and body exist in English, French text
// until then (and declares the French page canonical).
export function isArticleTranslated(article: ArticleSummary): boolean {
  return article.is_translated;
}

export function localizeArticle<T extends ArticleSummary>(article: T, lang: Locale): T {
  if (lang !== "en" || !article.is_translated) return article;

  const localized: T = {
    ...article,
    title: article.title_en ?? article.title,
    excerpt: filled(article.excerpt_en) ? article.excerpt_en : null,
    meta_description: filled(article.meta_description_en) ? article.meta_description_en : null,
  };

  if ("content" in article) {
    const full = article as unknown as Article;
    Object.assign(localized, {
      content: full.content_en ?? full.content,
      faq: full.faq_en ?? [],
      products: full.products.map((product) => localizeProduct(product, lang)),
    });
  }

  return localized;
}
