import { describe, expect, test, vi } from "vitest";
import { decideCatalogPath, type CatalogLookups, type ProductLookup } from "@/lib/catalogGuard";

function lookups(overrides: Partial<CatalogLookups> = {}): CatalogLookups {
  return {
    product: async (id): Promise<ProductLookup> => (id === 400 ? { id: 400, slug: "dvr-hikvision" } : "missing"),
    brandSlugs: async () => ["hikvision", "tp-link"],
    categorySlugs: async () => ["electronique", "maison"],
    article: async (slug) => (slug === "choisir-son-routeur" ? "found" : "missing"),
    ...overrides,
  };
}

describe("decideCatalogPath — products", () => {
  test("the canonical product URL renders as is", async () => {
    expect(await decideCatalogPath("/fr/products/400-dvr-hikvision", "", lookups())).toEqual({ kind: "pass" });
  });

  test("a bare id or an old slug gets a real redirect to the canonical URL, query kept", async () => {
    expect(await decideCatalogPath("/fr/products/400", "", lookups())).toEqual({
      kind: "redirect",
      path: "/fr/products/400-dvr-hikvision",
    });
    expect(await decideCatalogPath("/en/products/400-old-name", "?utm_source=wa", lookups())).toEqual({
      kind: "redirect",
      path: "/en/products/400-dvr-hikvision?utm_source=wa",
    });
  });

  test("a product without a slug has the bare id as its canonical URL", async () => {
    const noSlug = lookups({ product: async () => ({ id: 7 }) });
    expect(await decideCatalogPath("/fr/products/7", "", noSlug)).toEqual({ kind: "pass" });
    expect(await decideCatalogPath("/fr/products/7-anything", "", noSlug)).toEqual({
      kind: "redirect",
      path: "/fr/products/7",
    });
  });

  test("a removed product, or a non-numeric id, is a 404", async () => {
    expect(await decideCatalogPath("/fr/products/115-cable-av-3-rca", "", lookups())).toEqual({
      kind: "notFound",
      lang: "fr",
    });
    expect(await decideCatalogPath("/en/products/not-a-product", "", lookups())).toEqual({
      kind: "notFound",
      lang: "en",
    });
  });

  test("when the backend can't tell, the page renders as before (never a false 404)", async () => {
    const down = lookups({ product: async () => "unknown" });
    expect(await decideCatalogPath("/fr/products/400-dvr-hikvision", "", down)).toEqual({ kind: "pass" });
    expect(await decideCatalogPath("/fr/products/115", "", down)).toEqual({ kind: "pass" });
  });

  test("an encoded slug is compared decoded, like the page does", async () => {
    const accented = lookups({ product: async () => ({ id: 9, slug: "thé-vert" }) });
    expect(await decideCatalogPath("/fr/products/9-th%C3%A9-vert", "", accented)).toEqual({ kind: "pass" });
  });
});

describe("decideCatalogPath — brands and categories", () => {
  test("a known slug renders, an unknown one is a 404", async () => {
    expect(await decideCatalogPath("/fr/marques/hikvision", "?page=2", lookups())).toEqual({ kind: "pass" });
    expect(await decideCatalogPath("/fr/marques/inconnue", "", lookups())).toEqual({ kind: "notFound", lang: "fr" });
    expect(await decideCatalogPath("/en/categories/maison", "", lookups())).toEqual({ kind: "pass" });
    expect(await decideCatalogPath("/en/categories/inconnue", "", lookups())).toEqual({
      kind: "notFound",
      lang: "en",
    });
  });

  test("when the list couldn't be loaded, the page renders as before", async () => {
    const down = lookups({ brandSlugs: async () => null, categorySlugs: async () => null });
    expect(await decideCatalogPath("/fr/marques/inconnue", "", down)).toEqual({ kind: "pass" });
    expect(await decideCatalogPath("/fr/categories/inconnue", "", down)).toEqual({ kind: "pass" });
  });
});

describe("decideCatalogPath — collections", () => {
  test("a collection from lib/collections.ts renders, any other slug is a 404", async () => {
    expect(await decideCatalogPath("/fr/collections/promotions", "", lookups())).toEqual({ kind: "pass" });
    expect(await decideCatalogPath("/fr/collections/inexistante", "", lookups())).toEqual({
      kind: "notFound",
      lang: "fr",
    });
  });
});

describe("decideCatalogPath — everything else", () => {
  test("other pages are left alone, without calling the backend", async () => {
    const product = vi.fn();
    const spy = lookups({ product, brandSlugs: product, categorySlugs: product });
    for (const path of [
      "/fr",
      "/fr/boutique",
      "/fr/marques",
      "/fr/products/400-dvr-hikvision/opengraph-image/card",
      "/de/products/400",
    ]) {
      expect(await decideCatalogPath(path, "", spy)).toEqual({ kind: "pass" });
    }
    expect(product).not.toHaveBeenCalled();
  });

  test("the not-found page itself answers 404", async () => {
    expect(await decideCatalogPath("/en/introuvable", "", lookups())).toEqual({ kind: "notFound", lang: "en" });
  });
});

describe("decideCatalogPath — blog articles", () => {
  test("a published article renders, an unknown or unpublished one is a 404", async () => {
    expect(await decideCatalogPath("/fr/blog/choisir-son-routeur", "", lookups())).toEqual({ kind: "pass" });
    expect(await decideCatalogPath("/en/blog/brouillon", "", lookups())).toEqual({ kind: "notFound", lang: "en" });
  });

  test("the blog listing itself is never checked, and a backend failure lets the page decide", async () => {
    const article = vi.fn(async () => "unknown" as const);
    expect(await decideCatalogPath("/fr/blog", "", lookups({ article }))).toEqual({ kind: "pass" });
    expect(article).not.toHaveBeenCalled();
    expect(await decideCatalogPath("/fr/blog/choisir-son-routeur", "", lookups({ article }))).toEqual({ kind: "pass" });
  });
});
