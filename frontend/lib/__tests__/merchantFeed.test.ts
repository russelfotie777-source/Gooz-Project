import { describe, expect, test } from "vitest";
import { buildMerchantFeed, feedTitle, isGtin, merchantImageUrl } from "@/lib/merchantFeed";
import { SITE_URL } from "@/lib/siteUrl";
import type { Product, ProductImage, ProductVariant } from "@/lib/types";

function image(id: number, overrides: Partial<ProductImage> = {}): ProductImage {
  return {
    id,
    image_url: `https://cdn.example/products/${id}.avif`,
    thumbnail_url: null,
    is_primary: false,
    alt_text: null,
    product_variant_id: null,
    ...overrides,
  };
}

function variant(id: number, overrides: Partial<ProductVariant> = {}): ProductVariant {
  return {
    id,
    product_id: 42,
    name: null,
    display_name: null,
    size: null,
    color: null,
    material: null,
    base_price: 35000,
    promo_price: null,
    is_promotion: false,
    price: 35000,
    cost_price: null,
    tax_rate: null,
    barcode: null,
    is_active: true,
    images: [],
    stock_quantity: 4,
    ...overrides,
  };
}

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 42,
    name: "Routeur WiFi 6 SHP00042",
    slug: "routeur-wifi-6",
    description: "Routeur bi-bande <rapide> & stable.",
    meta_description: null,
    specifications: [],
    product_details: null,
    more_info: null,
    price_from: 35000,
    reference: "SHP00042",
    is_active: true,
    brand: { id: 1, name: "TP-Link", slug: "tp-link", logo: null, country_origin: null },
    categories: [{ id: 3, name: "Réseau", slug: "reseau", image: null, is_active: true, updated_at: "" }],
    images: [image(11), image(10, { is_primary: true })],
    variants: [variant(7)],
    stock_quantity: 4,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

// The <item> blocks of a feed, as plain strings.
function items(feed: string): string[] {
  return feed.split("<item>").slice(1);
}

describe("feedTitle", () => {
  test("drops the internal reference from the name", () => {
    expect(feedTitle({ name: "Multimètre MAS830 SHP00383", reference: "SHP00383" })).toBe("Multimètre MAS830");
    expect(feedTitle({ name: "SHP00383 - Multimètre", reference: "SHP00383" })).toBe("Multimètre");
    expect(feedTitle({ name: "Multimètre", reference: "SHP00383" })).toBe("Multimètre");
    expect(feedTitle({ name: "Enregistreur XVR 5MP SHP00271P4ch", reference: "SHP00271" })).toBe("Enregistreur XVR 5MP");
    expect(feedTitle({ name: "Multiprise PDU SHP00224 - Europe", reference: "PDU-8P" })).toBe("Multiprise PDU - Europe");
  });
});

describe("isGtin", () => {
  test("accepts only real EAN/UPC codes", () => {
    expect(isGtin("4006381333931")).toBe(true);
    expect(isGtin("4006381333932")).toBe(false);
    expect(isGtin("SHP00383")).toBe(false);
    expect(isGtin(null)).toBe(false);
  });
});

describe("buildMerchantFeed", () => {
  test("lists a single-variant product with Google's required fields", () => {
    const feed = buildMerchantFeed([product()], "fr");
    const [item] = items(feed);

    expect(feed).toContain('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">');
    expect(item).toContain("<g:id>SHP00042</g:id>");
    expect(item).toContain("<g:title>Routeur WiFi 6</g:title>");
    expect(item).toContain("<g:description>Routeur bi-bande &lt;rapide&gt; &amp; stable.</g:description>");
    expect(item).toContain(`<g:link>${SITE_URL}/fr/products/42-routeur-wifi-6</g:link>`);
    // Primary photo first, as JPEG copies.
    expect(item).toContain(`<g:image_link>${merchantImageUrl(42, 10)}</g:image_link>`);
    expect(item).toContain(`<g:additional_image_link>${merchantImageUrl(42, 11)}</g:additional_image_link>`);
    expect(merchantImageUrl(42, 10)).toBe(`${SITE_URL}/feeds/images/42/10.jpg`);
    expect(item).toContain("<g:availability>in_stock</g:availability>");
    expect(item).toContain("<g:price>35000 XAF</g:price>");
    expect(item).not.toContain("sale_price");
    expect(item).toContain("<g:condition>new</g:condition>");
    expect(item).toContain("<g:brand>TP-Link</g:brand>");
    expect(item).toContain("<g:identifier_exists>no</g:identifier_exists>");
    expect(item).toContain("<g:product_type>Réseau</g:product_type>");
    expect(item).not.toContain("item_group_id");
  });

  test("gives the promo as sale_price, and out_of_stock when nothing is left", () => {
    const onSale = product({
      variants: [variant(7, { is_promotion: true, promo_price: 29000, price: 29000 })],
      stock_quantity: 0,
    });
    const [item] = items(buildMerchantFeed([onSale], "fr"));

    expect(item).toContain("<g:price>35000 XAF</g:price>");
    expect(item).toContain("<g:sale_price>29000 XAF</g:sale_price>");
    expect(item).toContain("<g:availability>out_of_stock</g:availability>");
  });

  test("never claims stock it wasn't told about", () => {
    const [item] = items(buildMerchantFeed([product({ stock_quantity: undefined })], "fr"));
    expect(item).toContain("<g:availability>out_of_stock</g:availability>");
  });

  test("sends a real GTIN instead of identifier_exists", () => {
    const [item] = items(buildMerchantFeed([product({ variants: [variant(7, { barcode: "4006381333931" })] })], "fr"));
    expect(item).toContain("<g:gtin>4006381333931</g:gtin>");
    expect(item).not.toContain("identifier_exists");
  });

  test("groups variants that differ by size, each with its own id, price, stock, photo and link", () => {
    const grouped = product({
      images: [image(10, { is_primary: true }), image(20, { product_variant_id: 8 })],
      variants: [
        variant(7, { size: "8 ports", display_name: "8 ports", barcode: "SHP00042K8" }),
        variant(8, { size: "16 ports", display_name: "16 ports", base_price: 52000, price: 52000, stock_quantity: 0 }),
      ],
    });
    const [first, second] = items(buildMerchantFeed([grouped], "fr"));

    expect(first).toContain("<g:id>SHP00042K8</g:id>");
    expect(second).toContain("<g:id>SHP00042-8</g:id>");
    expect(first).toContain("<g:title>Routeur WiFi 6 - 8 ports</g:title>");
    expect(first).toContain(`<g:link>${SITE_URL}/fr/products/42-routeur-wifi-6?variant=7</g:link>`);
    expect(second).toContain("<g:price>52000 XAF</g:price>");
    expect(first).toContain("<g:availability>in_stock</g:availability>");
    expect(second).toContain("<g:availability>out_of_stock</g:availability>");
    expect(second).toContain(`<g:image_link>${merchantImageUrl(42, 20)}</g:image_link>`);
    expect(first).toContain("<g:item_group_id>SHP00042</g:item_group_id>");
    expect(first).toContain("<g:size>8 ports</g:size>");
  });

  test("lists variants Google can't tell apart as separate products", () => {
    const speeds = product({
      variants: [variant(7, { display_name: "100Mbps" }), variant(8, { display_name: "1000Mbps" })],
    });
    const feedItems = items(buildMerchantFeed([speeds], "fr"));

    expect(feedItems).toHaveLength(2);
    expect(feedItems[1]).toContain("<g:title>Routeur WiFi 6 - 1000Mbps</g:title>");
    expect(feedItems.join("")).not.toContain("item_group_id");
  });

  test("doesn't group variants when an attribute is set on only some of them", () => {
    // Mirrors a real case: an Extender HDMI 4K whose 60 m variant alone had
    // `color` set, while the 120 m/200 m variants had none. Grouping them
    // under a shared item_group_id by that lone `color` value would make
    // Merchant Center reject the group as items it can't tell apart.
    const lengths = product({
      variants: [
        variant(7, { display_name: "60 m", color: "Noir" }),
        variant(8, { display_name: "120 m" }),
        variant(9, { display_name: "200 m" }),
      ],
    });
    const feedItems = items(buildMerchantFeed([lengths], "fr"));

    expect(feedItems).toHaveLength(3);
    expect(feedItems.join("")).not.toContain("item_group_id");
  });

  test("leaves out products with no photo or no price", () => {
    const feed = buildMerchantFeed(
      [product({ images: [] }), product({ id: 43, variants: [variant(9, { base_price: 0, price: 0 })] })],
      "fr"
    );
    expect(items(feed)).toHaveLength(0);
  });

  test("English feed: translated products only, in English, with /en links", () => {
    const translated = product({ name_en: "WiFi 6 Router SHP00042", description_en: "Dual-band router." });
    const untranslated = product({ id: 43, slug: "autre", reference: "SHP00043" });
    const feedItems = items(buildMerchantFeed([translated, untranslated], "en"));

    expect(feedItems).toHaveLength(1);
    expect(feedItems[0]).toContain("<g:title>WiFi 6 Router</g:title>");
    expect(feedItems[0]).toContain("<g:description>Dual-band router.</g:description>");
    expect(feedItems[0]).toContain(`<g:link>${SITE_URL}/en/products/42-routeur-wifi-6</g:link>`);
  });
});
