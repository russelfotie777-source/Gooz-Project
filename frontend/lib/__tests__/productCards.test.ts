import { describe, expect, test } from "vitest";
import { cardExcerpt, toCard } from "@/lib/api";
import type { Product } from "@/lib/types";

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 7,
    name: "Routeur Tenda AC10",
    name_en: "Tenda AC10 router",
    slug: "routeur-tenda-ac10",
    description: "Routeur Wi-Fi rapide. ".repeat(30),
    description_en: "Fast Wi-Fi router. ".repeat(30),
    meta_description: "Résumé SEO",
    meta_description_en: "SEO summary",
    specifications: [{ label: "Wi-Fi", value: "5" }],
    specifications_en: [{ label: "Wi-Fi", value: "5" }],
    product_details: "Détails",
    product_details_en: "Details",
    more_info: "Infos",
    more_info_en: "Info",
    price_from: 15000,
    reference: "SHP00042",
    is_active: true,
    brand: { id: 3, name: "Tenda", slug: "tenda", logo: "brands/tenda.avif", country_origin: "CN", is_active: true } as Product["brand"],
    categories: [{ id: 9, name: "Réseau", name_en: "Network", slug: "reseau", image: "x.avif", is_active: true } as never],
    images: [{ id: 1, image_url: "a.avif", thumbnail_url: "a-thumb.avif", is_primary: true, alt_text: null }] as Product["images"],
    variants: [
      {
        id: 11,
        base_price: 20000,
        promo_price: 15000,
        is_promotion: true,
        price: 15000,
        cost_price: 9000,
        tax_rate: 19.25,
        is_active: true,
        images: [{ id: 2, image_url: "b.avif" }],
      } as unknown as Product["variants"][number],
    ],
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
    ...overrides,
  };
}

describe("toCard — product lists carry what a card shows, nothing more", () => {
  test("long texts are dropped, the description cut to two lines' worth", () => {
    const card = toCard(product());

    expect(card.description!.length).toBeLessThanOrEqual(160);
    expect(card.description!.endsWith("…")).toBe(true);
    expect(card.description_en!.startsWith("Fast Wi-Fi router.")).toBe(true);
    expect(card.specifications).toEqual([]);
    expect(card.specifications_en).toEqual([]);
    expect(card.product_details).toBeNull();
    expect(card.more_info_en).toBeNull();
    expect(card.meta_description).toBeNull();
  });

  test("what the card shows stays: name, prices, photos, brand, categories", () => {
    const card = toCard(product());

    expect(card.name).toBe("Routeur Tenda AC10");
    expect(card.name_en).toBe("Tenda AC10 router");
    expect(card.price_from).toBe(15000);
    expect(card.images).toHaveLength(1);
    expect(card.images[0]).toMatchObject({ image_url: "a-thumb.avif", thumbnail_url: null });
    expect(card.variants[0]).toMatchObject({ id: 11, base_price: 20000, promo_price: 15000, is_promotion: true });
    expect(card.brand).toEqual({ id: 3, name: "Tenda", slug: "tenda", logo: "brands/tenda.avif" });
    expect(card.categories).toEqual([{ id: 9, name: "Réseau", name_en: "Network", slug: "reseau" }]);
  });

  test("the variants' internal figures never reach the page", () => {
    const variant = toCard(product()).variants[0];
    expect(variant.cost_price).toBeNull();
    expect(variant.tax_rate).toBeNull();
    expect(variant.images).toEqual([]);
  });

  test("a short description is kept whole, whitespace flattened", () => {
    expect(cardExcerpt("Câble  HDMI\n2 m")).toBe("Câble HDMI 2 m");
    expect(cardExcerpt("   ")).toBeNull();
    expect(cardExcerpt(null)).toBeNull();
  });
});
