import type { MetadataRoute } from "next";
import { getAllArticles, getBrands, getCategories, getProductsPage } from "@/lib/api";
import { COLLECTIONS } from "@/lib/collections";
import { locales, type Locale } from "@/lib/i18n/config";
import { availableLocales, isArticleTranslated, isCategoryTranslated, isProductTranslated } from "@/lib/localize";
import { productPath } from "@/lib/productUrl";
import { hreflangAlternates } from "@/lib/seo";
import { SITE_URL } from "@/lib/siteUrl";

// Public, indexable pages only — the private routes (cart, checkout,
// compte...) are left out on purpose; they carry a noindex tag instead.
const STATIC_PATHS = [
  "",
  "boutique",
  "blog",
  "marques",
  "a-propos",
  "aide",
  "comment-acheter",
  "conditions-achat",
  "conditions-utilisation",
  "frais-livraison",
  "politique-confidentialite",
  "politique-retour",
  "tout-sur-la-livraison",
];

function localizedUrl(locale: string, path: string): string {
  return `${SITE_URL}/${locale}${path ? `/${path}` : ""}`;
}

// Same fr/en/x-default set as each page's own <link rel="alternate"> tags
// (lib/seo.ts), made absolute — sitemaps don't resolve relative URLs.
// `available`: a product or category not translated yet only exists in
// French (lib/localize.ts) — its English URL is left out, like its hreflang.
function alternates(path: string, available: readonly Locale[] = locales) {
  return {
    languages: Object.fromEntries(
      Object.entries(hreflangAlternates(path, available)).map(([hreflang, href]) => [hreflang, `${SITE_URL}${href}`])
    ),
  };
}

// Backend caps per_page at 200 (see ProductController::index) — looping
// pages instead of a single fetch so the sitemap doesn't silently truncate
// once the catalogue grows past that.
async function allActiveProducts() {
  const first = await getProductsPage({ per_page: 200, page: 1 });
  const products = [...first.products];

  for (let page = 2; page <= first.lastPage; page++) {
    const next = await getProductsPage({ per_page: 200, page });
    products.push(...next.products);
  }

  return products;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Same switch as app/robots.ts — while this deploy isn't the canonical
  // production domain (beta.shopitech.cm today), skip even generating a
  // sitemap: robots.ts already disallows everything, so a populated sitemap
  // here would just be dead weight (or, worse, something a crawler that
  // ignores robots.txt could still use to discover and index the whole
  // catalogue under the wrong domain).
  if (process.env.NEXT_PUBLIC_ALLOW_INDEXING !== "true") {
    return [];
  }

  const [categories, brands, products, articles] = await Promise.all([
    getCategories(),
    getBrands(),
    allActiveProducts(),
    // The blog must never cost the sitemap its catalogue entries.
    getAllArticles().catch(() => []),
  ]);

  const staticEntries: MetadataRoute.Sitemap = STATIC_PATHS.flatMap((path) =>
    locales.map((locale) => ({
      url: localizedUrl(locale, path),
      changeFrequency:
        path === "" || path === "boutique" ? ("daily" as const) : path === "blog" ? ("weekly" as const) : ("yearly" as const),
      priority: path === "" ? 1 : 0.5,
      alternates: alternates(path),
    }))
  );

  const categoryEntries: MetadataRoute.Sitemap = categories.flatMap((category) => {
    const available = availableLocales(isCategoryTranslated(category));

    return available.map((locale) => ({
      url: localizedUrl(locale, `categories/${category.slug}`),
      lastModified: category.updated_at,
      changeFrequency: "weekly" as const,
      priority: 0.8,
      alternates: alternates(`categories/${category.slug}`, available),
    }));
  });

  const brandEntries: MetadataRoute.Sitemap = brands.flatMap((brand) =>
    locales.map((locale) => ({
      url: localizedUrl(locale, `marques/${brand.slug}`),
      changeFrequency: "weekly" as const,
      priority: 0.6,
      alternates: alternates(`marques/${brand.slug}`),
    }))
  );

  // "pour-vous" is personalized and noindex (see collections/[slug]/page.tsx).
  const collectionEntries: MetadataRoute.Sitemap = COLLECTIONS.filter((collection) => !collection.personal).flatMap(
    (collection) =>
      locales.map((locale) => ({
        url: localizedUrl(locale, `collections/${collection.slug}`),
        changeFrequency: "daily" as const,
        priority: 0.6,
        alternates: alternates(`collections/${collection.slug}`),
      }))
  );

  const productEntries: MetadataRoute.Sitemap = products.flatMap((product) => {
    const path = productPath(product).replace(/^\//, "");
    const available = availableLocales(isProductTranslated(product));

    return available.map((locale) => ({
      url: localizedUrl(locale, path),
      lastModified: product.updated_at,
      changeFrequency: "weekly" as const,
      priority: 0.7,
      alternates: alternates(path, available),
    }));
  });

  // Untranslated articles: French URL only, like products.
  const articleEntries: MetadataRoute.Sitemap = articles.flatMap((article) => {
    const available = availableLocales(isArticleTranslated(article));

    return available.map((locale) => ({
      url: localizedUrl(locale, `blog/${article.slug}`),
      lastModified: article.updated_at,
      changeFrequency: "monthly" as const,
      priority: 0.6,
      alternates: alternates(`blog/${article.slug}`, available),
    }));
  });

  return [
    ...staticEntries,
    ...categoryEntries,
    ...brandEntries,
    ...collectionEntries,
    ...productEntries,
    ...articleEntries,
  ];
}
