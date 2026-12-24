import { describe, expect, test, vi } from "vitest";
import {
  createLookupCache,
  decideCatalogPath,
  productFromIndex,
  type CatalogLookups,
  type ProductLookup,
} from "@/lib/catalogGuard";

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

describe("createLookupCache — stale-while-revalidate", () => {
  test("a fresh answer is reused without calling the backend again", async () => {
    let time = 0;
    const cached = createLookupCache(() => time);
    const loader = vi.fn(async () => ["tenda"]);

    await cached("brands", loader, () => true);
    time = 59_000;
    expect(await cached("brands", loader, () => true)).toEqual(["tenda"]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  test("an expired answer is served at once while a fresh one loads in the background", async () => {
    let time = 0;
    const cached = createLookupCache(() => time);
    let release: (value: string[]) => void = () => {};
    const loader = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(["tenda"])
      .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));

    await cached("brands", loader, () => true);
    time = 61_000;
    // Doesn't wait for the slow refresh.
    expect(await cached("brands", loader, () => true)).toEqual(["tenda"]);
    expect(loader).toHaveBeenCalledTimes(2);

    release(["tenda", "hikvision"]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cached("brands", loader, () => true)).toEqual(["tenda", "hikvision"]);
  });

  test("a failed refresh keeps the last good answer", async () => {
    let time = 0;
    const cached = createLookupCache(() => time);
    const loader = vi.fn<() => Promise<string[] | null>>().mockResolvedValueOnce(["tenda"]).mockResolvedValue(null);
    const isDefinite = (value: string[] | null) => value !== null;

    await cached("brands", loader, isDefinite);
    time = 61_000;
    await cached("brands", loader, isDefinite);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cached("brands", loader, isDefinite)).toEqual(["tenda"]);
  });

  test("concurrent first requests share one backend call", async () => {
    const cached = createLookupCache(() => 0);
    const loader = vi.fn(async () => ["tenda"]);

    await Promise.all([cached("brands", loader, () => true), cached("brands", loader, () => true)]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  test("an indefinite answer (backend down) is never cached", async () => {
    const cached = createLookupCache(() => 0);
    const loader = vi.fn<() => Promise<string[] | null>>().mockResolvedValueOnce(null).mockResolvedValueOnce(["tenda"]);

    expect(await cached("brands", loader, (value) => value !== null)).toBeNull();
    expect(await cached("brands", loader, (value) => value !== null)).toEqual(["tenda"]);
  });
});

describe("productFromIndex — product URLs checked against the slug index", () => {
  const index = async () => new Map([[400, "dvr-hikvision"]]);

  test("a product in the index is answered without a lookup of its own", async () => {
    const single = vi.fn(async (): Promise<ProductLookup> => "missing");
    expect(await productFromIndex(400, index, single)).toEqual({ id: 400, slug: "dvr-hikvision" });
    expect(single).not.toHaveBeenCalled();
  });

  test("a product the index doesn't know is looked up on its own (new, or really gone)", async () => {
    const single = vi.fn(async (): Promise<ProductLookup> => ({ id: 401, slug: "new-product" }));
    expect(await productFromIndex(401, index, single)).toEqual({ id: 401, slug: "new-product" });
    expect(single).toHaveBeenCalledWith(401);
  });

  test("no index (old API, backend down): the one-by-one lookup as before", async () => {
    const single = vi.fn(async (): Promise<ProductLookup> => "unknown");
    expect(await productFromIndex(400, async () => null, single)).toBe("unknown");
  });
});
