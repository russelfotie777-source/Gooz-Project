import type { Locale } from "./i18n/config";
import { getDictionary } from "./i18n/getDictionary";
import { isProductTranslated, localizeProduct } from "./localize";
import { productPath } from "./productUrl";
import { SITE_URL } from "./siteUrl";
import { commonVariantAttributes, variantSku } from "./structuredData";
import type { Product, ProductImage, ProductVariant } from "./types";

// Product feed for Google Merchant Center (free listings and Shopping ads):
// RSS 2.0 with Google's g: namespace, one <item> per variant. Served by
// app/feeds/google-merchant.xml (French) and google-merchant-en.xml.
// Spec: https://support.google.com/merchants/answer/7052112
//
// The ids, prices and availability are the same as the product page's
// structured data (lib/structuredData.ts): Merchant Center checks the feed
// against the landing page and disapproves items that disagree.

// Merchant Center limits (product data specification).
const TITLE_MAX = 150;
const DESCRIPTION_MAX = 5000;
const ADDITIONAL_IMAGES_MAX = 10;

const VARIANT_ATTRIBUTES = ["size", "color", "material"] as const;

// Photos are stored as AVIF, which Merchant Center doesn't accept: the feed
// points at a JPEG copy instead (app/feeds/images/[productId]/[image]).
export function merchantImageUrl(productId: number, imageId: number): string {
  return `${SITE_URL}/feeds/images/${productId}/${imageId}.jpg`;
}

// Characters XML 1.0 forbids (most control characters) would make Merchant
// Center reject the whole file, not just one item.
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function xml(text: string): string {
  return text
    .replace(INVALID_XML_CHARS, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

// Many product names carry an internal reference ("Multimètre MAS830
// SHP00383"), sometimes another product's or a variant's (SHP00271P4ch):
// meaningless to a shopper, so it's left out of the feed title.
const INTERNAL_REFERENCE = /\bSHP\d{3,}[A-Za-z0-9]*\b/g;

export function feedTitle(product: Pick<Product, "name" | "reference">): string {
  const reference = product.reference.trim();
  const withoutCodes = product.name.replace(INTERNAL_REFERENCE, " ");
  const name = reference ? withoutCodes.split(reference).join(" ") : withoutCodes;
  return name
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—,;:]+|[\s\-–—,;:]+$/g, "")
    .trim();
}

// XAF has no minor unit: "5500 XAF", never "5500.00 XAF".
function price(amount: number): string {
  return `${Math.round(amount)} XAF`;
}

// A real EAN/UPC (8, 12, 13 or 14 digits with a valid check digit) — the
// catalogue's barcodes are internal codes today (SHP00383...), and sending
// those as gtin would get the items disapproved.
export function isGtin(code: string | null | undefined): code is string {
  if (!code || !/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

function primaryFirst(images: ProductImage[]): ProductImage[] {
  return [...images].sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
}

// A variant's own photos first, then the product's shared ones (not tied to
// another variant).
function variantImages(product: Product, variant: ProductVariant | null): ProductImage[] {
  if (!variant) return primaryFirst(product.images);
  const own = product.images.filter((img) => img.product_variant_id === variant.id);
  const shared = product.images.filter((img) => img.product_variant_id == null);
  const images = [...primaryFirst(own), ...primaryFirst(shared)];
  return images.length > 0 ? images : primaryFirst(product.images);
}

interface FeedItem {
  id: string;
  title: string;
  description: string;
  link: string;
  images: ProductImage[];
  variant: ProductVariant;
  stock: number | undefined;
  groupId: string | null;
}

function tag(name: string, value: string | null | undefined): string {
  return value ? `      <g:${name}>${xml(value)}</g:${name}>\n` : "";
}

function renderItem(product: Product, item: FeedItem): string {
  const { variant } = item;
  const onSale =
    variant.is_promotion && variant.promo_price != null && variant.promo_price > 0 && variant.promo_price < variant.base_price;
  const gtin = isGtin(variant.barcode) ? variant.barcode : null;
  const [mainImage, ...moreImages] = item.images;

  return (
    "    <item>\n" +
    tag("id", item.id) +
    tag("title", truncate(item.title, TITLE_MAX)) +
    tag("description", truncate(item.description, DESCRIPTION_MAX)) +
    tag("link", item.link) +
    tag("image_link", merchantImageUrl(product.id, mainImage.id)) +
    moreImages
      .slice(0, ADDITIONAL_IMAGES_MAX)
      .map((img) => tag("additional_image_link", merchantImageUrl(product.id, img.id)))
      .join("") +
    // No stock figure at all (backend without with_stock) is not a reason to
    // claim items are available.
    tag("availability", item.stock != null && item.stock > 0 ? "in_stock" : "out_of_stock") +
    tag("price", price(variant.base_price)) +
    (onSale ? tag("sale_price", price(variant.promo_price!)) : "") +
    tag("condition", "new") +
    tag("brand", product.brand?.name) +
    tag("gtin", gtin) +
    // No GTIN, and no MPN in the catalogue: Google must be told so, or it
    // keeps asking for one.
    (gtin ? "" : tag("identifier_exists", "no")) +
    tag("item_group_id", item.groupId) +
    (item.groupId
      ? VARIANT_ATTRIBUTES.map((attribute) => tag(attribute, variant[attribute])).join("")
      : "") +
    tag("product_type", product.categories?.[0]?.name) +
    "    </item>\n"
  );
}

function productItems(product: Product, lang: Locale): FeedItem[] {
  const variants = product.variants.filter((v) => v.is_active && v.base_price > 0);
  if (variants.length === 0 || product.images.length === 0) return [];

  const title = feedTitle(product);
  const description = (product.description || product.meta_description || title).replace(/\s+/g, " ").trim();
  const link = `${SITE_URL}/${lang}${productPath(product)}`;

  if (variants.length === 1) {
    return [
      {
        id: product.reference,
        title,
        description,
        link,
        images: variantImages(product, null),
        variant: variants[0],
        stock: product.stock_quantity,
        groupId: null,
      },
    ];
  }

  // Grouped as variants only when every one of them carries a value for an
  // attribute Google knows (size, color, material) and that value actually
  // differs across them — shared with the product page's JSON-LD
  // (commonVariantAttributes, lib/structuredData.ts) so both agree on
  // whether this is a real variant group. Merchant Center disapproves a
  // group whose items it can't tell apart by a common attribute, which a
  // naive "do raw values differ" check can miss: one variant having a
  // color and the others having none isn't the group varying by color.
  // Ungrouped (100 Mbps / Gigabit...) each one is listed as its own
  // product, its title naming the variant.
  const grouped = commonVariantAttributes(variants).length > 0;

  return variants.map((variant) => ({
    id: variantSku(product, variant),
    title: variant.display_name ? `${title} - ${variant.display_name}` : title,
    description,
    link: `${link}?variant=${variant.id}`,
    images: variantImages(product, variant),
    variant,
    stock: variant.stock_quantity,
    groupId: grouped ? product.reference : null,
  }));
}

// English feed: only the products translated so far, like the sitemap's
// English URLs — the others' /en page is French content.
export function buildMerchantFeed(products: Product[], lang: Locale): string {
  const items = products
    .filter((product) => lang === "fr" || isProductTranslated(product))
    .map((product) => localizeProduct(product, lang))
    .flatMap((product) => productItems(product, lang).map((item) => renderItem(product, item)))
    .join("");

  const description = getDictionary(lang).seo.homeDescription;

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n' +
    "  <channel>\n" +
    "    <title>Shopitech</title>\n" +
    `    <link>${xml(`${SITE_URL}/${lang}`)}</link>\n` +
    `    <description>${xml(description)}</description>\n` +
    items +
    "  </channel>\n" +
    "</rss>\n"
  );
}
