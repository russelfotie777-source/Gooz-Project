import type { Article, ArticleFaqItem, Brand, Category, Product, ProductReviews, ProductVariant } from "./types";
import { markdownText } from "./markdown";
import { resolveMediaUrl, type DeliveryFeeRange } from "./api";
import { CONTACT_EMAIL, SOCIAL_LINKS, WHATSAPP_NUMBER } from "./contact";
import { SITE_URL } from "./siteUrl";

// Square app icon (512x512): Google wants a logo at least 112x112, which the
// wide wordmark (315x62) isn't.
const LOGO_URL = `${SITE_URL}/icons/icon-512.png`;
const ORGANIZATION_ID = `${SITE_URL}/#organization`;

// Facts only, all already public on the site (lib/legal/aboutUs.ts,
// deliveryFees.ts, the WhatsApp button, the footer's social links).
export function organizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "OnlineStore",
    "@id": ORGANIZATION_ID,
    name: "Shopitech",
    url: SITE_URL,
    logo: LOGO_URL,
    image: `${SITE_URL}/og/og-shopitech-fr.png`,
    email: CONTACT_EMAIL,
    address: {
      "@type": "PostalAddress",
      streetAddress: "Quartier Akwa Douche",
      addressLocality: "Douala",
      addressCountry: "CM",
    },
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      telephone: `+${WHATSAPP_NUMBER}`,
      email: CONTACT_EMAIL,
      availableLanguage: ["French", "English"],
      areaServed: "CM",
    },
    areaServed: [
      { "@type": "City", name: "Douala" },
      { "@type": "City", name: "Yaoundé" },
    ],
    sameAs: SOCIAL_LINKS.map((social) => social.url),
    parentOrganization: {
      "@type": "Organization",
      name: "iTech Services SARL",
      url: "https://itechservices.cm",
    },
  };
}

export function websiteSchema(lang: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Shopitech",
    url: `${SITE_URL}/${lang}`,
    inLanguage: lang,
    publisher: { "@id": ORGANIZATION_ID },
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_URL}/${lang}/recherche?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

interface BreadcrumbItem {
  name: string;
  url: string;
}

export function breadcrumbSchema(items: BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

// How many of the latest reviews go into the JSON-LD next to the rating:
// enough for Google to read real review text, without bloating the page.
const SCHEMA_REVIEW_LIMIT = 5;

// Everything sold on Shopitech is new (no used or refurbished listings).
const NEW_CONDITION = "https://schema.org/NewCondition";

/**
 * Delivery, as /frais-livraison describes it: Cameroon only (Douala and
 * Yaoundé today), fee computed per order between the admin's min and max
 * caps (`fees`, from /delivery/fee-range), within 30 min-48 h in Douala and
 * 24-72 h in Yaoundé, so 0 to 3 days in all. Google asks for a rate: the
 * real range is given (maxValue = the most an order can cost).
 */
export function shippingDetailsSchema(fees: DeliveryFeeRange) {
  return {
    "@type": "OfferShippingDetails",
    shippingRate: {
      "@type": "MonetaryAmount",
      minValue: fees.min_fee,
      maxValue: fees.max_fee,
      currency: "XAF",
    },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: "CM" },
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 1, unitCode: "DAY" },
      transitTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 2, unitCode: "DAY" },
    },
  };
}

/**
 * Returns, as /politique-retour describes them: only a defective or
 * non-conforming item, reported within 7 days of delivery, brought back to
 * the Douala head office, refunded or exchanged. No change-of-mind returns,
 * which is why the fee is given for defects only (itemDefectReturnFees),
 * never as a general free-returns promise.
 */
export function returnPolicySchema(lang: string) {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "CM",
    returnPolicyCountry: "CM",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: 7,
    returnMethod: "https://schema.org/ReturnInStore",
    // Same fact as itemDefectReturnFees below (only defects are ever
    // returned, see /politique-retour): Google's product snippet validator
    // separately asks for this more generic property too.
    returnFees: "https://schema.org/FreeReturn",
    itemDefectReturnFees: "https://schema.org/FreeReturn",
    refundType: "https://schema.org/FullRefund",
    merchantReturnLink: `${SITE_URL}/${lang}/politique-retour`,
  };
}

function availability(stock: number | null | undefined) {
  if (stock == null) return undefined;
  return stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock";
}

interface OfferContext {
  lang: string;
  /** Null when the fee range couldn't be fetched: shippingDetails is then left out rather than guessed. */
  shippingFees: DeliveryFeeRange | null;
}

function offerSchema(url: string, price: number, stock: number | null | undefined, context: OfferContext) {
  return {
    "@type": "Offer",
    url,
    priceCurrency: "XAF",
    price,
    itemCondition: NEW_CONDITION,
    availability: availability(stock),
    seller: { "@id": ORGANIZATION_ID },
    shippingDetails: context.shippingFees ? shippingDetailsSchema(context.shippingFees) : undefined,
    hasMerchantReturnPolicy: returnPolicySchema(context.lang),
  };
}

// Schema.org properties a variant can differ by, as Google reads variesBy.
const VARIANT_ATTRIBUTES = [
  ["size", "https://schema.org/size"],
  ["color", "https://schema.org/color"],
  ["material", "https://schema.org/material"],
] as const;

/**
 * Which of size/color/material actually tell these variants apart — shared
 * by the product page's JSON-LD (variesBy) and the Merchant Center feed
 * (item_group_id grouping, lib/merchantFeed.ts), so both agree on whether a
 * product is a real variant group.
 *
 * An attribute only counts if EVERY variant carries a value for it: Google
 * requires each Product in a ProductGroup (and each item grouped under the
 * same item_group_id) to have every property the group claims to vary by.
 * Naively comparing raw values (`v.size ?? ""`) breaks this — a variant
 * missing the field counts as the distinct value "", which makes the set
 * look like it "varies" even when only one variant out of several actually
 * has that attribute at all (that was this project's actual bug: an
 * Extender HDMI 4K whose 60 m variant alone had a `color` value, reported
 * by Search Console as an invalid variesBy).
 */
export function commonVariantAttributes(
  variants: Pick<ProductVariant, "size" | "color" | "material">[]
): (typeof VARIANT_ATTRIBUTES)[number][0][] {
  return VARIANT_ATTRIBUTES.filter(
    ([key]) => variants.every((v) => v[key]) && new Set(variants.map((v) => v[key])).size > 1
  ).map(([key]) => key);
}

// The identifier Google gets for one variant of a multi-variant product —
// shared with the Merchant Center feed (lib/merchantFeed.ts), so the feed's
// items and the page's structured data name each variant the same way.
// A single-variant product goes by its reference instead.
export function variantSku(product: Pick<Product, "reference">, variant: Pick<ProductVariant, "id" | "barcode">): string {
  return variant.barcode || `${product.reference}-${variant.id}`;
}

// imageUrls: every product photo, primary first — Google picks the best fit
// for each surface (results, Shopping, Images) from several.
//
// A product with several active variants (8 or 16 ports, 100 or 305 m...)
// becomes a ProductGroup with one Product per variant, each with its own
// price, stock and SKU: Google doesn't use a single "from" price for
// those. Each variant's URL preselects it on the page (?variant=id, see
// ProductDetail); the canonical URL stays the product's.
export function productSchema(
  product: Product,
  absoluteUrl: string,
  imageUrls: string[],
  reviews?: ProductReviews,
  context: OfferContext = { lang: "fr", shippingFees: null }
) {
  // Only with at least one approved review: Google's review snippets (stars
  // in results) need the same average/count the page itself shows, and an
  // aggregateRating with no review behind it is invalid.
  const rated = reviews != null && reviews.summary.count > 0 && reviews.summary.average != null;

  const shared = {
    "@context": "https://schema.org",
    name: product.name,
    description: product.description || undefined,
    image: imageUrls.length > 0 ? imageUrls : undefined,
    brand: product.brand ? { "@type": "Brand", name: product.brand.name } : undefined,
    category: product.categories?.[0]?.name,
    url: absoluteUrl,
    aggregateRating: rated
      ? {
          "@type": "AggregateRating",
          ratingValue: reviews.summary.average,
          reviewCount: reviews.summary.count,
          bestRating: 5,
          worstRating: 1,
        }
      : undefined,
    review: rated
      ? reviews.items.slice(0, SCHEMA_REVIEW_LIMIT).map((r) => ({
          "@type": "Review",
          // Same name the page shows under the review (ReviewForm).
          author: { "@type": "Person", name: r.user?.name ?? r.guest_name ?? "Client Shopitech" },
          datePublished: r.created_at.slice(0, 10),
          reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
          reviewBody: r.comment || undefined,
        }))
      : undefined,
  };

  const variants = product.variants.filter((v) => v.is_active);
  const commonAttributes = variants.length > 1 ? commonVariantAttributes(variants) : [];

  // A ProductGroup is only valid when variesBy is non-empty and every
  // member variant carries each of its properties — commonAttributes is
  // empty, meaning not even one of size/color/material is shared by every
  // variant (e.g. variants that really differ by length, which this
  // catalogue has no dedicated field for), it's rendered as a plain
  // Product below instead of an invalid ProductGroup.
  if (variants.length > 1 && commonAttributes.length > 0) {
    const variesBy = VARIANT_ATTRIBUTES.filter(([key]) => commonAttributes.includes(key)).map(([, property]) => property);

    return {
      ...shared,
      "@type": "ProductGroup",
      productGroupID: product.reference,
      variesBy,
      hasVariant: variants.map((variant) => {
        const ownImages = variant.images.map((img) => resolveMediaUrl(img.image_url));
        const images = ownImages.length > 0 ? ownImages : imageUrls;
        return {
          "@type": "Product",
          name: variant.display_name ? `${product.name} (${variant.display_name})` : product.name,
          sku: variantSku(product, variant),
          image: images.length > 0 ? images : undefined,
          size: variant.size || undefined,
          color: variant.color || undefined,
          material: variant.material || undefined,
          offers: offerSchema(`${absoluteUrl}?variant=${variant.id}`, variant.price, variant.stock_quantity, context),
        };
      }),
    };
  }

  const price = variants[0]?.price ?? product.price_from;

  return {
    ...shared,
    "@type": "Product",
    sku: product.reference,
    offers: price != null ? offerSchema(absoluteUrl, price, product.stock_quantity, context) : undefined,
  };
}

export function categoryBreadcrumb(lang: string, category: Category) {
  return breadcrumbSchema([
    { name: "Shopitech", url: `${SITE_URL}/${lang}` },
    { name: category.name, url: `${SITE_URL}/${lang}/categories/${category.slug}` },
  ]);
}

export function brandBreadcrumb(lang: string, brand: Brand) {
  return breadcrumbSchema([
    { name: "Shopitech", url: `${SITE_URL}/${lang}` },
    { name: brand.name, url: `${SITE_URL}/${lang}/marques/${brand.slug}` },
  ]);
}

export function productBreadcrumb(lang: string, product: Product, absoluteUrl: string) {
  const items: BreadcrumbItem[] = [{ name: "Shopitech", url: `${SITE_URL}/${lang}` }];

  const primaryCategory = product.categories?.[0];
  if (primaryCategory) {
    items.push({
      name: primaryCategory.name,
      url: `${SITE_URL}/${lang}/categories/${primaryCategory.slug}`,
    });
  }

  items.push({ name: product.name, url: absoluteUrl });

  return breadcrumbSchema(items);
}

// ---------------------------------------------------------------------------
// Blog (app/[lang]/blog). `article` is already localized (lib/localize.ts).

export function blogBreadcrumb(lang: string, blogName: string, article?: { title: string; url: string }) {
  const items: BreadcrumbItem[] = [
    { name: "Shopitech", url: `${SITE_URL}/${lang}` },
    { name: blogName, url: `${SITE_URL}/${lang}/blog` },
  ];
  if (article) items.push({ name: article.title, url: article.url });
  return breadcrumbSchema(items);
}

export function articleSchema(
  article: Pick<Article, "title" | "published_at" | "updated_at" | "cover_image">,
  opts: { url: string; description: string; lang: string; wordCount?: number }
) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: article.title.slice(0, 110),
    description: opts.description,
    image: article.cover_image ? [resolveMediaUrl(article.cover_image)] : [`${SITE_URL}/og/og-shopitech-${opts.lang}.png`],
    datePublished: article.published_at,
    dateModified: article.updated_at,
    inLanguage: opts.lang,
    mainEntityOfPage: opts.url,
    url: opts.url,
    wordCount: opts.wordCount,
    author: { "@type": "Organization", name: "Shopitech", url: SITE_URL },
    publisher: { "@id": ORGANIZATION_ID },
  };
}

// Answers in plain text (their Markdown stripped): Google shows FAQ text
// as is.
export function faqSchema(items: ArticleFaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: markdownText(item.answer) },
    })),
  };
}
