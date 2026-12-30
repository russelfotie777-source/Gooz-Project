import { describe, expect, test } from "vitest";
import { organizationSchema, productSchema, websiteSchema } from "@/lib/structuredData";
import { SITE_URL } from "@/lib/siteUrl";
import type { Product, ProductReviews, ProductVariant, Review } from "@/lib/types";

const product = {
  id: 42,
  name: "Routeur WiFi 6",
  slug: "routeur-wifi-6",
  description: "Routeur bi-bande.",
  meta_description: null,
  specifications: [],
  product_details: null,
  more_info: null,
  price_from: 35000,
  reference: "NET-042",
  is_active: true,
  images: [],
  variants: [],
  stock_quantity: 3,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
} satisfies Product;

describe("organizationSchema", () => {
  const org = organizationSchema();

  test("uses a square logo Google accepts, not the wide wordmark", () => {
    expect(org.logo).toBe(`${SITE_URL}/icons/icon-512.png`);
    expect(org.logo).not.toMatch(/\s/);
  });

  test("carries the public contact details and Douala address", () => {
    expect(org).toMatchObject({
      "@type": "OnlineStore",
      email: "contact@shopitech.cm",
      address: { addressLocality: "Douala", addressCountry: "CM" },
      contactPoint: { contactType: "customer service", telephone: "+237688407756" },
    });
  });

  test("links the official social accounts, without tracking params", () => {
    expect(org.sameAs).toEqual([
      "https://www.facebook.com/Shopitechsarl",
      "https://www.instagram.com/_shopitech_/",
      "https://www.tiktok.com/@shopitech_officiel",
    ]);
    for (const url of org.sameAs) expect(url).not.toMatch(/[?&](_r|_t|knvt|rdid|share_url)=/);
  });
});

describe("websiteSchema", () => {
  test("points its publisher at the organization by @id", () => {
    expect(websiteSchema("fr").publisher).toEqual({ "@id": organizationSchema()["@id"] });
  });
});

describe("productSchema", () => {
  const url = `${SITE_URL}/fr/products/42-routeur-wifi-6`;

  test("lists every photo given, in order", () => {
    const schema = productSchema(product, url, ["https://cdn/a.jpg", "https://cdn/b.jpg"]);
    expect(schema.image).toEqual(["https://cdn/a.jpg", "https://cdn/b.jpg"]);
  });

  test("omits image entirely when the product has no photo", () => {
    expect(productSchema(product, url, []).image).toBeUndefined();
  });

  // Offer of a product with at most one variant (a plain Product).
  function offerOf(schema: ReturnType<typeof productSchema>) {
    if (schema["@type"] !== "Product" || !("offers" in schema)) throw new Error("expected a Product");
    return schema.offers;
  }

  test("offer names Shopitech as the seller", () => {
    expect(offerOf(productSchema(product, url, []))).toMatchObject({
      priceCurrency: "XAF",
      price: 35000,
      seller: { "@id": organizationSchema()["@id"] },
      availability: "https://schema.org/InStock",
    });
  });

  function review(overrides: Partial<Review>): Review {
    return {
      id: 1,
      user: null,
      guest_name: "Marie",
      product_id: 42,
      rating: 5,
      comment: "Très bon routeur.",
      is_approved: true,
      created_at: "2026-12-10T09:30:00Z",
      ...overrides,
    };
  }

  test("no rating at all without an approved review", () => {
    const schema = productSchema(product, url, [], { items: [], summary: { average: null, count: 0 } });
    expect(schema.aggregateRating).toBeUndefined();
    expect(schema.review).toBeUndefined();
    expect(productSchema(product, url, []).aggregateRating).toBeUndefined();
  });

  test("carries the real average and the count of every approved review", () => {
    const reviews: ProductReviews = {
      items: [review({ id: 1 }), review({ id: 2, rating: 4 })],
      summary: { average: 4.3, count: 18 },
    };
    expect(productSchema(product, url, [], reviews).aggregateRating).toEqual({
      "@type": "AggregateRating",
      ratingValue: 4.3,
      reviewCount: 18,
      bestRating: 5,
      worstRating: 1,
    });
  });

  test("lists at most 5 reviews, with the name shown on the page", () => {
    const items = [
      review({ id: 1, user: { id: 9, name: "Jean Client" }, guest_name: null }),
      review({ id: 2, guest_name: null, comment: null, rating: 3 }),
      ...[3, 4, 5, 6, 7].map((id) => review({ id })),
    ];
    const schema = productSchema(product, url, [], { items, summary: { average: 4.7, count: 7 } });

    expect(schema.review).toHaveLength(5);
    expect(schema.review?.[0]).toEqual({
      "@type": "Review",
      author: { "@type": "Person", name: "Jean Client" },
      datePublished: "2026-12-10",
      reviewRating: { "@type": "Rating", ratingValue: 5, bestRating: 5, worstRating: 1 },
      reviewBody: "Très bon routeur.",
    });
    expect(schema.review?.[1]).toMatchObject({
      author: { name: "Client Shopitech" },
      reviewRating: { ratingValue: 3 },
      reviewBody: undefined,
    });
  });

  test("offer is new, with Shopitech's return policy in the page language", () => {
    expect(offerOf(productSchema(product, url, [], undefined, { lang: "en", shippingFees: null }))).toMatchObject({
      itemCondition: "https://schema.org/NewCondition",
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: "CM",
        merchantReturnDays: 7,
        returnMethod: "https://schema.org/ReturnInStore",
        merchantReturnLink: `${SITE_URL}/en/politique-retour`,
      },
    });
  });

  test("shipping is the admin's fee range to Cameroon, left out when unknown", () => {
    const fees = { min_fee: 800, max_fee: 5000 };
    expect(offerOf(productSchema(product, url, [], undefined, { lang: "fr", shippingFees: fees }))).toMatchObject({
      shippingDetails: {
        shippingRate: { minValue: 800, maxValue: 5000, currency: "XAF" },
        shippingDestination: { addressCountry: "CM" },
        deliveryTime: { handlingTime: { maxValue: 1, unitCode: "DAY" }, transitTime: { maxValue: 2, unitCode: "DAY" } },
      },
    });
    expect(offerOf(productSchema(product, url, []))?.shippingDetails).toBeUndefined();
  });

  function variant(overrides: Partial<ProductVariant>): ProductVariant {
    return {
      id: 1,
      product_id: 42,
      name: null,
      display_name: null,
      size: null,
      color: null,
      material: null,
      base_price: 30000,
      promo_price: null,
      is_promotion: false,
      price: 30000,
      cost_price: null,
      tax_rate: null,
      barcode: null,
      is_active: true,
      images: [],
      ...overrides,
    };
  }

  test("a product with one active variant stays a single Product at that variant's price", () => {
    const schema = productSchema(
      { ...product, variants: [variant({ id: 1, price: 30000 }), variant({ id: 2, price: 45000, is_active: false })] },
      url,
      []
    );
    expect(schema["@type"]).toBe("Product");
    expect(offerOf(schema)).toMatchObject({ price: 30000, url });
  });

  test("several active variants become a ProductGroup, one offer per variant", () => {
    const schema = productSchema(
      {
        ...product,
        variants: [
          variant({ id: 7, display_name: "100Mbps", size: "100Mbps", price: 30000, barcode: "SHP-100", stock_quantity: 4 }),
          variant({ id: 8, display_name: "100/1000Mbps", size: "1000Mbps", price: 40000, stock_quantity: 0 }),
        ],
      },
      url,
      ["https://cdn/a.jpg"]
    );

    expect(schema).toMatchObject({
      "@type": "ProductGroup",
      name: "Routeur WiFi 6",
      productGroupID: "NET-042",
      variesBy: ["https://schema.org/size"],
    });
    if (schema["@type"] !== "ProductGroup" || !("hasVariant" in schema)) throw new Error("expected a ProductGroup");
    expect(schema.hasVariant).toHaveLength(2);
    expect(schema.hasVariant[0]).toMatchObject({
      "@type": "Product",
      name: "Routeur WiFi 6 (100Mbps)",
      sku: "SHP-100",
      image: ["https://cdn/a.jpg"],
      size: "100Mbps",
      offers: { price: 30000, url: `${url}?variant=7`, availability: "https://schema.org/InStock" },
    });
    expect(schema.hasVariant[1]).toMatchObject({
      sku: "NET-042-8",
      offers: { price: 40000, url: `${url}?variant=8`, availability: "https://schema.org/OutOfStock" },
    });
  });

  test("an attribute present on only some variants is not used to group them", () => {
    // Mirrors a real Search Console error: an Extender HDMI 4K whose 60 m
    // variant alone had `color` set, while the 120 m/200 m variants had
    // none — none of size/color/material was actually common to all
    // three, so a ProductGroup with variesBy: color was invalid (Google
    // requires every member to carry every variesBy property).
    const schema = productSchema(
      {
        ...product,
        variants: [
          variant({ id: 1, display_name: "60 m", color: "Noir", price: 50000 }),
          variant({ id: 2, display_name: "120 m", price: 70000 }),
          variant({ id: 3, display_name: "200 m", price: 90000 }),
        ],
      },
      url,
      []
    );

    expect(schema["@type"]).toBe("Product");
    expect(offerOf(schema)).toMatchObject({ price: 50000 });
  });

  test("an attribute present on every variant but with the same value everywhere does not count as varying", () => {
    const schema = productSchema(
      {
        ...product,
        variants: [
          variant({ id: 1, size: "1.5 m", material: "PVC", price: 3000 }),
          variant({ id: 2, size: "3 m", material: "PVC", price: 4000 }),
          variant({ id: 3, size: "5 m", material: "PVC", price: 5000 }),
        ],
      },
      url,
      []
    );

    expect(schema).toMatchObject({ "@type": "ProductGroup", variesBy: ["https://schema.org/size"] });
  });
});
