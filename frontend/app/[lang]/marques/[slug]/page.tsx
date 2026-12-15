import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BrandPage from "@/components/BrandPage/BrandPage";
import StructuredData from "@/components/StructuredData/StructuredData";
import { getBrandIntro, getBrands, resolveMediaUrl } from "@/lib/api";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { parsePageParam } from "@/lib/pagination";
import { metaDescription, pageMetadata, paginatedPath } from "@/lib/seo";
import { brandBreadcrumb } from "@/lib/structuredData";

// Same pattern as app/[lang]/categories/[slug]/page.tsx: no dedicated
// "get brand by slug" endpoint exists (Admin\BrandController's {brand}
// route-binds by id, not slug — see BrandController::show()), so this
// fetches the full (cached) brand list and finds the match itself, same as
// the category page already does for categories.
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

  let brands: Awaited<ReturnType<typeof getBrands>>;
  try {
    brands = await getBrands();
  } catch {
    // Backend unreachable: no metadata, but never a 404 for what may be a
    // perfectly real brand — the page itself decides, as before.
    return {};
  }
  const brand = brands.find((item) => item.slug === slug);
  // The list loaded fine and the slug isn't in it: render the not-found
  // page (noindex, no canonical). Status stays 200 here — see the note on
  // app/[lang]/loading.tsx in products/[id]/page.tsx; a full page load gets
  // its real 404 from proxy.ts instead (lib/catalogGuard.ts).
  if (!brand) notFound();

  const { seo } = getDictionary(resolvedLang);
  // The introduction written for this brand (admin), cut to snippet length;
  // the generic sentence only when there's none in this language.
  const intro = await getBrandIntro(brand.slug, resolvedLang);
  const pageLabel = pageNumber > 1 ? ` — ${seo.pageNumber(pageNumber)}` : "";

  return pageMetadata({
    lang: resolvedLang,
    // Page 2+ is its own canonical URL (see paginatedPath) with its own
    // title, so the products listed only there stay discoverable.
    path: paginatedPath(`marques/${brand.slug}`, pageNumber),
    title: `${brand.name}${pageLabel}`,
    description: `${intro ? metaDescription(intro) : seo.brandDescription(brand.name)}${pageNumber > 1 ? ` ${seo.pageNumber(pageNumber)}.` : ""}`,
    images: brand.logo ? [{ url: resolveMediaUrl(brand.logo), alt: brand.name }] : undefined,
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

  const brands = await getBrands().catch(() => []);
  const brand = brands.find((b) => b.slug === slug);
  if (!brand) notFound();
  const pageNumber = parsePageParam(page);
  // First page only, same as the category page: page 2+ are their own
  // canonical URLs and would just repeat the paragraph.
  const introText = pageNumber === 1 ? await getBrandIntro(slug, resolvedLang).catch(() => null) : null;
  const intro = introText
    ? { title: getDictionary(resolvedLang).category.aboutTitle(brand.name), text: introText }
    : null;

  return (
    <>
      <StructuredData data={brandBreadcrumb(resolvedLang, brand)} />
      <BrandPage brand={brand} page={pageNumber} intro={intro} />
    </>
  );
}
