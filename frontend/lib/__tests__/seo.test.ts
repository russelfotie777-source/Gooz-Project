import { describe, expect, test } from "vitest";
import {
  canonicalAlternates,
  defaultOgImage,
  hreflangAlternates,
  localizedPath,
  metaDescription,
  NOINDEX,
  openGraphFor,
  pageMetadata,
  paginatedPath,
} from "@/lib/seo";

describe("localizedPath", () => {
  test("returns the bare /{lang} for an empty path (home)", () => {
    expect(localizedPath("fr", "")).toBe("/fr");
  });

  test("prefixes a real path with /{lang}/", () => {
    expect(localizedPath("en", "categories/tv")).toBe("/en/categories/tv");
  });
});

describe("hreflangAlternates", () => {
  test("builds one entry per locale plus x-default, pointing at the French version", () => {
    expect(hreflangAlternates("products/42-iphone")).toEqual({
      fr: "/fr/products/42-iphone",
      en: "/en/products/42-iphone",
      "x-default": "/fr/products/42-iphone",
    });
  });

  test("still returns every locale for the home path", () => {
    expect(hreflangAlternates("")).toEqual({ fr: "/fr", en: "/en", "x-default": "/fr" });
  });
});

describe("canonicalAlternates", () => {
  test("pairs the canonical URL for the given lang with every hreflang alternate", () => {
    expect(canonicalAlternates("en", "categories/tv")).toEqual({
      canonical: "/en/categories/tv",
      languages: { fr: "/fr/categories/tv", en: "/en/categories/tv", "x-default": "/fr/categories/tv" },
    });
  });
});

describe("paginatedPath", () => {
  test("keeps page 1 on the bare path, never ?page=1", () => {
    expect(paginatedPath("categories/tv", 1)).toBe("categories/tv");
  });

  test("gives every later page its own URL", () => {
    expect(paginatedPath("categories/tv", 3)).toBe("categories/tv?page=3");
    expect(canonicalAlternates("fr", paginatedPath("categories/tv", 2)).canonical).toBe("/fr/categories/tv?page=2");
  });
});

describe("openGraphFor", () => {
  test("always carries site name, type, locale and the page's own URL", () => {
    expect(openGraphFor("fr", "categories/tv", { title: "TV" })).toMatchObject({
      siteName: "Shopitech",
      type: "website",
      locale: "fr_FR",
      alternateLocale: ["en_US"],
      url: "/fr/categories/tv",
      title: "TV",
    });
  });

  test("falls back to the default share image when the page has none", () => {
    expect(openGraphFor("en", "marques/hp").images).toEqual([defaultOgImage("en")]);
    expect(openGraphFor("en", "marques/hp", { images: [] }).images).toEqual([defaultOgImage("en")]);
  });

  test("leaves images out entirely when the route generates its own (opengraph-image file)", () => {
    const og = openGraphFor("fr", "products/1-tv", { images: "file" });
    expect(og).not.toHaveProperty("images");
    expect(og).toMatchObject({ siteName: "Shopitech", url: "/fr/products/1-tv" });
  });

  test("uses the page's own image when it has one", () => {
    const images = [{ url: "https://cdn.example/tv.jpg", alt: "TV" }];
    expect(openGraphFor("fr", "products/1-tv", { images }).images).toEqual(images);
  });
});

describe("defaultOgImage", () => {
  test("is a 1200x630 image per language", () => {
    expect(defaultOgImage("fr")).toMatchObject({ url: "/og/og-shopitech-fr.png", width: 1200, height: 630 });
    expect(defaultOgImage("en").url).toBe("/og/og-shopitech-en.png");
  });
});

describe("pageMetadata", () => {
  test("keeps title, description, canonical and share tags consistent", () => {
    const metadata = pageMetadata({ lang: "fr", path: "boutique", title: "Toute la boutique", description: "Tout le catalogue." });

    expect(metadata.title).toBe("Toute la boutique");
    expect(metadata.description).toBe("Tout le catalogue.");
    expect(metadata.alternates?.canonical).toBe("/fr/boutique");
    expect(metadata.openGraph).toMatchObject({
      url: "/fr/boutique",
      title: "Toute la boutique",
      description: "Tout le catalogue.",
      images: [defaultOgImage("fr")],
    });
    expect(metadata).not.toHaveProperty("robots");
  });

  test("passes an absolute title through and uses its text for og:title", () => {
    const metadata = pageMetadata({ lang: "en", path: "", title: { absolute: "Shopitech: home" }, description: "d" });

    expect(metadata.title).toEqual({ absolute: "Shopitech: home" });
    expect(metadata.openGraph).toMatchObject({ title: "Shopitech: home", url: "/en" });
  });

  test("forwards robots only when given", () => {
    const metadata = pageMetadata({ lang: "fr", path: "x", title: "x", description: "x", robots: { index: false, follow: true } });
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });
});

describe("metaDescription", () => {
  test("leaves a short description untouched, just flattening whitespace", () => {
    expect(metaDescription("  Routeur WiFi\n\nTP-Link  ")).toBe("Routeur WiFi TP-Link");
  });

  test("strips HTML tags", () => {
    expect(metaDescription("<p>Caméra <strong>4K</strong></p>")).toBe("Caméra 4K");
  });

  test("cuts a long description on a word boundary, with an ellipsis, within the limit", () => {
    const long = "Switch réseau ".repeat(30);
    const result = metaDescription(long);

    expect(result.length).toBeLessThanOrEqual(160);
    expect(result.endsWith("…")).toBe(true);
    expect(result).not.toMatch(/\s…$/);
    expect(long.startsWith(result.slice(0, -1))).toBe(true);
  });
});

describe("NOINDEX", () => {
  test("is a plain no-index, no-follow directive", () => {
    expect(NOINDEX).toEqual({ index: false, follow: false });
  });
});
