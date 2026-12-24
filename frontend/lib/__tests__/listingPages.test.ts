import { describe, expect, test } from "vitest";
import { listingPageRewrite, publicListingUrl } from "@/lib/listingPages";

describe("listingPageRewrite — ?page=N to the static internal page", () => {
  test("page 2+ of a category or brand goes to its /p/N route", () => {
    expect(listingPageRewrite("/fr/categories/reseau-wifi", "?page=2")).toBe("/fr/categories/reseau-wifi/p/2");
    expect(listingPageRewrite("/en/marques/tenda", "?page=12")).toBe("/en/marques/tenda/p/12");
  });

  test("other query parameters are kept", () => {
    expect(listingPageRewrite("/fr/marques/tenda", "?utm_source=fb&page=3")).toBe(
      "/fr/marques/tenda/p/3?utm_source=fb"
    );
  });

  test("page 1, no page, or a nonsense page: the static page 1 answers as is", () => {
    expect(listingPageRewrite("/fr/categories/reseau-wifi", "")).toBeNull();
    expect(listingPageRewrite("/fr/categories/reseau-wifi", "?page=1")).toBeNull();
    expect(listingPageRewrite("/fr/categories/reseau-wifi", "?page=abc")).toBeNull();
    expect(listingPageRewrite("/fr/categories/reseau-wifi", "?page=2.5")).toBeNull();
  });

  test("only category and brand listings are concerned", () => {
    expect(listingPageRewrite("/fr/recherche", "?q=tenda&page=2")).toBeNull();
    expect(listingPageRewrite("/fr/categories", "?page=2")).toBeNull();
    expect(listingPageRewrite("/fr/categories/reseau-wifi/p/2", "?page=3")).toBeNull();
  });
});

describe("publicListingUrl — a direct visit to the internal page goes back to the public URL", () => {
  test("/p/N becomes ?page=N", () => {
    expect(publicListingUrl("/fr/categories/reseau-wifi/p/2", "")).toBe("/fr/categories/reseau-wifi?page=2");
    expect(publicListingUrl("/en/marques/tenda/p/4", "?utm_source=fb")).toBe("/en/marques/tenda?utm_source=fb&page=4");
  });

  test("an invalid internal page goes back to page 1", () => {
    expect(publicListingUrl("/fr/marques/tenda/p/1", "")).toBe("/fr/marques/tenda");
    expect(publicListingUrl("/fr/marques/tenda/p/x", "?page=9")).toBe("/fr/marques/tenda");
  });

  test("public URLs are left alone", () => {
    expect(publicListingUrl("/fr/marques/tenda", "?page=2")).toBeNull();
  });
});

describe("blog listing filters", () => {
  test("a type and/or page 2+ go to the static internal route", () => {
    expect(listingPageRewrite("/fr/blog", "?type=guide")).toBe("/fr/blog/f/guide/1");
    expect(listingPageRewrite("/fr/blog", "?type=guide&page=2")).toBe("/fr/blog/f/guide/2");
    expect(listingPageRewrite("/en/blog", "?page=3")).toBe("/en/blog/f/all/3");
  });

  test("the plain blog, or an unknown type on page 1, is the static page itself", () => {
    expect(listingPageRewrite("/fr/blog", "")).toBeNull();
    expect(listingPageRewrite("/fr/blog", "?type=nope")).toBeNull();
    expect(listingPageRewrite("/fr/blog", "?page=1")).toBeNull();
  });

  test("articles are untouched", () => {
    expect(listingPageRewrite("/fr/blog/choisir-son-routeur", "?page=2")).toBeNull();
  });

  test("a direct visit to the internal route goes back to the public URL", () => {
    expect(publicListingUrl("/fr/blog/f/guide/2", "")).toBe("/fr/blog?type=guide&page=2");
    expect(publicListingUrl("/fr/blog/f/all/3", "")).toBe("/fr/blog?page=3");
    expect(publicListingUrl("/fr/blog/f/guide/1", "")).toBe("/fr/blog?type=guide");
  });
});
