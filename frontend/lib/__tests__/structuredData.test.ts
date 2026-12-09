import { describe, expect, test } from "vitest";
import { organizationSchema, productSchema, websiteSchema } from "@/lib/structuredData";
import { SITE_URL } from "@/lib/siteUrl";
import type { Product } from "@/lib/types";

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

  test("offer names Shopitech as the seller", () => {
    expect(productSchema(product, url, []).offers).toMatchObject({
      priceCurrency: "XAF",
      price: 35000,
      seller: { "@id": organizationSchema()["@id"] },
      availability: "https://schema.org/InStock",
    });
  });
});
