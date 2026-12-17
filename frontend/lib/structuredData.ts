import type { Brand, Category, Product, ProductReviews } from "./types";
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

// imageUrls: every product photo, primary first — Google picks the best fit
// for each surface (results, Shopping, Images) from several.
// How many of the latest reviews go into the JSON-LD next to the rating:
// enough for Google to read real review text, without bloating the page.
const SCHEMA_REVIEW_LIMIT = 5;

export function productSchema(product: Product, absoluteUrl: string, imageUrls: string[], reviews?: ProductReviews) {
  // Only with at least one approved review: Google's review snippets (stars
  // in results) need the same average/count the page itself shows, and an
  // aggregateRating with no review behind it is invalid.
  const rated = reviews != null && reviews.summary.count > 0 && reviews.summary.average != null;

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description || undefined,
    sku: product.reference,
    image: imageUrls.length > 0 ? imageUrls : undefined,
    brand: product.brand ? { "@type": "Brand", name: product.brand.name } : undefined,
    category: product.categories?.[0]?.name,
    url: absoluteUrl,
    offers:
      product.price_from != null
        ? {
            "@type": "Offer",
            url: absoluteUrl,
            priceCurrency: "XAF",
            seller: { "@id": ORGANIZATION_ID },
            price: product.price_from,
            availability:
              product.stock_quantity == null
                ? undefined
                : product.stock_quantity > 0
                  ? "https://schema.org/InStock"
                  : "https://schema.org/OutOfStock",
          }
        : undefined,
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
