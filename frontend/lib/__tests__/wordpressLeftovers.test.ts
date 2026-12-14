import { describe, expect, test } from "vitest";
import { isWordPressLeftover } from "@/lib/wordpressLeftovers";

describe("isWordPressLeftover", () => {
  test("old blog posts, archives and WordPress folders are gone", () => {
    for (const path of [
      "/2025/11/06/provident-est-id-placeat/",
      "/2025/11/06/provident-est-id-placeat",
      "/2025/11",
      "/category/non-classe/",
      "/tag/promo",
      "/sample-page/",
      "/feed/",
      "/comments/feed",
      "/wp-admin/",
      "/wp-json/wp/v2/posts",
    ]) {
      expect(isWordPressLeftover(path), path).toBe(true);
    }
  });

  test("the new site's own URLs, and old shop URLs that redirect, are not", () => {
    for (const path of [
      "/",
      "/fr",
      "/fr/categories/routeurs",
      "/fr/2025/11/06/x",
      "/categories",
      "/categorie-produit/routeur/",
      "/produit/cable-vga-3m/",
      "/tagada",
      "/feedback",
      "/202",
    ]) {
      expect(isWordPressLeftover(path), path).toBe(false);
    }
  });
});
