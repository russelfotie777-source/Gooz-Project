import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import ProductPage from "@/components/ProductPage/ProductPage";
import StructuredData from "@/components/StructuredData/StructuredData";
import {
  ApiValidationError,
  getAlsoViewedProducts,
  getBanners,
  getDeliveryFeeRange,
  getProduct,
  getProductReviews,
  NO_REVIEWS,
  getProducts,
  getRelatedProducts,
  resolveMediaUrl,
} from "@/lib/api";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { availableLocales, isProductTranslated, localizeProduct } from "@/lib/localize";
import { productPath } from "@/lib/productUrl";
import { localizedPath, metaDescription, pageMetadata } from "@/lib/seo";
import { SITE_URL } from "@/lib/siteUrl";
import { productBreadcrumb, productSchema } from "@/lib/structuredData";
import type { Product } from "@/lib/types";

// parseInt stops at the first non-digit, so "42-iphone-15-pro" and a bare
// "42" (old/shared link, see lib/productUrl.ts) both resolve the same way —
// the slug after the id is cosmetic, never the lookup key.
function parseProductId(idParam: string): number | null {
  const numericId = parseInt(idParam, 10);
  return Number.isNaN(numericId) ? null : numericId;
}

// A malformed escape ("%E0") would make decodeURIComponent throw — and the
// page 500 — instead of just redirecting to the right URL.
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; id: string }>;
}): Promise<Metadata> {
  const { lang, id } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";
  const numericId = parseProductId(id);
  if (numericId === null) notFound();

  let raw: Product;
  try {
    raw = await getProduct(numericId);
  } catch (error) {
    // Only a real "this product doesn't exist" renders the not-found page
    // from here (noindex, no canonical). The HTTP status stays 200 here:
    // app/[lang]/loading.tsx streams its spinner before this runs, and
    // headers can't change after that (see Next's loading.md, "Status
    // Codes"). A full page load of a removed product gets its real 404 from
    // proxy.ts before this point (lib/catalogGuard.ts); this covers in-app
    // navigations. A backend hiccup must never turn a real product into a
    // not-found page: the page below handles that case as before.
    if (error instanceof ApiValidationError && error.status === 404) notFound();
    return {};
  }
  const product = localizeProduct(raw, resolvedLang);

  const description = metaDescription(
    product.meta_description?.trim() ||
      product.description?.trim() ||
      getDictionary(resolvedLang).seo.productDescriptionFallback(product.name)
  );

  return pageMetadata({
    lang: resolvedLang,
    path: productPath(product).replace(/^\//, ""),
    title: product.name,
    description,
    // Share image = the product card from the colocated opengraph-image.tsx.
    images: "file",
    // Until it's translated, the English URL shows the French text: it then
    // points its canonical at the French page (see lib/localize.ts).
    available: availableLocales(isProductTranslated(raw)),
  });
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang, id } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  const numericId = parseProductId(id);
  const rawProduct = numericId === null ? null : await getProduct(numericId).catch(() => null);
  if (!rawProduct) notFound();
  // Texts in the page language (English when translated, else French).
  const product = localizeProduct(rawProduct, resolvedLang);

  // "/products/42" or "/products/42-old-name" (shared link, renamed product)
  // still find the product by its id — send them to the one official URL so
  // search engines and share counts consolidate on it. Query string (utm_*
  // from campaigns...) is kept. On a full page load proxy.ts has already
  // sent a real 308 (lib/catalogGuard.ts); this one, past the loading
  // spinner, can only redirect in the browser.
  const canonicalPath = productPath(product);
  if (safeDecode(id) !== canonicalPath.replace(/^\/products\//, "")) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(await searchParams)) {
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item);
    }
    const queryString = query.toString();
    permanentRedirect(`${localizedPath(resolvedLang, canonicalPath.replace(/^\//, ""))}${queryString ? `?${queryString}` : ""}`);
  }

  // The main product above already has to succeed (404s otherwise) — a
  // failure on any of these secondary calls isn't worth taking down a page
  // that otherwise loaded fine; each just shows its section as empty. Run
  // them in parallel rather than one after another — they're independent
  // network calls, so awaiting each in turn only adds up their latencies
  // for no benefit.
  const [relatedProducts, alsoViewedProducts, brandProductsRaw, adBanners, reviews, shippingFees] = await Promise.all([
    getRelatedProducts(product.id).catch(() => []),
    getAlsoViewedProducts(product.id).catch(() => []),
    product.brand
      ? getProducts({ brand_id: product.brand.id, per_page: 12 }).catch(() => [])
      : Promise.resolve([]),
    getBanners("product").catch(() => []),
    getProductReviews(product.id).catch(() => NO_REVIEWS),
    getDeliveryFeeRange().catch(() => null),
  ]);

  // Same brand, minus the product itself and whatever already showed up in
  // the two sections above — no point suggesting the same item three times.
  const shownProductIds = new Set([
    product.id,
    ...relatedProducts.map((p) => p.id),
    ...alsoViewedProducts.map((p) => p.id),
  ]);
  const brandProducts = brandProductsRaw.filter((p) => !shownProductIds.has(p.id)).slice(0, 8);

  // ?variant=<id> (the variant URLs in the structured data, Google Shopping
  // links) opens the page on that variant instead of the cheapest one.
  const variantParam = (await searchParams).variant;
  const requestedVariantId = Number(Array.isArray(variantParam) ? variantParam[0] : variantParam);
  const initialVariantId = product.variants.some((v) => v.is_active && v.id === requestedVariantId)
    ? requestedVariantId
    : undefined;

  const absoluteUrl = `${SITE_URL}${localizedPath(resolvedLang, productPath(product).replace(/^\//, ""))}`;
  // Primary photo first, then the rest in their gallery order.
  const imageUrls = [...product.images]
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
    .map((img) => resolveMediaUrl(img.image_url));

  return (
    <>
      <StructuredData data={productSchema(product, absoluteUrl, imageUrls, reviews, { lang: resolvedLang, shippingFees })} />
      <StructuredData data={productBreadcrumb(resolvedLang, product, absoluteUrl)} />
      <ProductPage
        product={product}
        initialVariantId={initialVariantId}
        relatedProducts={relatedProducts}
        alsoViewedProducts={alsoViewedProducts}
        brandProducts={brandProducts}
        adBanners={adBanners}
        reviews={reviews}
      />
    </>
  );
}
