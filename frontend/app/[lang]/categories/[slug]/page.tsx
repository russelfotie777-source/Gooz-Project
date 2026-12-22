import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CategoryPage from "@/components/CategoryPage/CategoryPage";
import StructuredData from "@/components/StructuredData/StructuredData";
import { getCategories, getCategoryIntro, resolveMediaUrl } from "@/lib/api";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { availableLocales, isCategoryTranslated, localizeCategory } from "@/lib/localize";
import { parsePageParam } from "@/lib/pagination";
import { metaDescription, pageMetadata, paginatedPath } from "@/lib/seo";
import { categoryBreadcrumb } from "@/lib/structuredData";

// Duplicates CategoryPage's own getCategories() call — Next dedupes
// identical fetches within one request, so this doesn't cost a second
// round-trip. An unknown slug renders the not-found page right here (see
// below); CategoryPage keeps its own notFound() for when this returned early.
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string; slug: string }>;
  searchParams: Promise<{ page?: string }>;
}): Promise<Metadata> {
  const { lang, slug } = await params;
  const { page } = await searchParams;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";
  const pageNumber = parsePageParam(page);

  let categories: Awaited<ReturnType<typeof getCategories>>;
  try {
    categories = await getCategories();
  } catch {
    // Backend unreachable: no metadata, but never a 404 for what may be a
    // perfectly real category — the page itself decides, as before.
    return {};
  }
  const found = categories.find((item) => item.slug === slug);
  // The list loaded fine and the slug isn't in it: render the not-found
  // page (noindex, no canonical). Status stays 200 here — see the note on
  // app/[lang]/loading.tsx in products/[id]/page.tsx; a full page load gets
  // its real 404 from proxy.ts instead (lib/catalogGuard.ts).
  if (!found) notFound();
  const category = localizeCategory(found, resolvedLang);

  const { seo } = getDictionary(resolvedLang);
  // The introduction written for this category (admin), cut to snippet
  // length; the generic sentence only when there's none in this language.
  const intro = await getCategoryIntro(category.slug, resolvedLang);
  const pageLabel = pageNumber > 1 ? ` — ${seo.pageNumber(pageNumber)}` : "";

  return pageMetadata({
    lang: resolvedLang,
    // Page 2+ is its own canonical URL (see paginatedPath) with its own
    // title, so the products listed only there stay discoverable.
    path: paginatedPath(`categories/${category.slug}`, pageNumber),
    title: `${category.name}${pageLabel}`,
    description: `${intro ? metaDescription(intro) : seo.categoryDescription(category.name)}${pageNumber > 1 ? ` ${seo.pageNumber(pageNumber)}.` : ""}`,
    images: category.image ? [{ url: resolveMediaUrl(category.image), alt: category.name }] : undefined,
    // English page only once the category has an English name (see lib/localize.ts).
    available: availableLocales(isCategoryTranslated(found)),
  });
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string; slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { lang, slug } = await params;
  const { page } = await searchParams;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  // Duplicates generateMetadata's own getCategories() call — same
  // deduping as noted there. Skipped silently if not found; CategoryPage's
  // own notFound() call is what actually 404s.
  const categories = await getCategories().catch(() => []);
  const found = categories.find((c) => c.slug === slug);
  const category = found ? localizeCategory(found, resolvedLang) : undefined;
  const pageNumber = parsePageParam(page);
  // First page only: page 2+ are their own canonical URLs (paginatedPath),
  // and the same paragraph on each of them would just be duplicate text.
  const introText = category && pageNumber === 1 ? await getCategoryIntro(slug, resolvedLang).catch(() => null) : null;
  const intro =
    category && introText
      ? { title: getDictionary(resolvedLang).category.aboutTitle(category.name), text: introText }
      : null;

  return (
    <>
      {category && <StructuredData data={categoryBreadcrumb(resolvedLang, category)} />}
      <CategoryPage categorySlug={slug} page={pageNumber} intro={intro} lang={resolvedLang} />
    </>
  );
}
