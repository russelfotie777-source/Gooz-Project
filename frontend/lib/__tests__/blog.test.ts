import { describe, expect, test } from "vitest";
import { blogListPath } from "@/components/BlogPage/blogFormat";
import { localizeArticle } from "@/lib/localize";
import { SITE_URL } from "@/lib/siteUrl";
import { articleSchema, faqSchema } from "@/lib/structuredData";
import type { Article } from "@/lib/types";

const article: Article = {
  id: 1,
  type: "guide",
  title: "Bien choisir son routeur",
  title_en: "Choosing the right router",
  slug: "bien-choisir-son-routeur",
  excerpt: "Résumé",
  excerpt_en: null,
  meta_description: null,
  meta_description_en: null,
  cover_image: null,
  is_translated: true,
  published_at: "2026-12-20T08:00:00+01:00",
  updated_at: "2026-12-22T08:00:00+01:00",
  content: "## Portée",
  content_en: "## Range",
  faq: [{ question: "WiFi 6 ?", answer: "**Oui**, si vos appareils le gèrent." }],
  faq_en: [],
  products: [],
};

describe("localizeArticle", () => {
  test("English page of a translated article: English texts, no French leftovers", () => {
    const en = localizeArticle(article, "en");
    expect(en.title).toBe("Choosing the right router");
    expect(en.content).toBe("## Range");
    expect(en.excerpt).toBeNull();
    expect(en.faq).toEqual([]);
  });

  test("untranslated article and French page stay French", () => {
    expect(localizeArticle({ ...article, is_translated: false }, "en").title).toBe("Bien choisir son routeur");
    expect(localizeArticle(article, "fr")).toBe(article);
  });
});

describe("blog structured data", () => {
  test("BlogPosting with dates, publisher and the default image when there's no cover", () => {
    const schema = articleSchema(article, { url: `${SITE_URL}/fr/blog/x`, description: "Desc", lang: "fr" });
    expect(schema).toMatchObject({
      "@type": "BlogPosting",
      headline: "Bien choisir son routeur",
      datePublished: article.published_at,
      dateModified: article.updated_at,
      image: [`${SITE_URL}/og/og-shopitech-fr.png`],
      publisher: { "@id": `${SITE_URL}/#organization` },
    });
  });

  test("FAQPage answers are plain text", () => {
    expect(faqSchema(article.faq).mainEntity[0]).toEqual({
      "@type": "Question",
      name: "WiFi 6 ?",
      acceptedAnswer: { "@type": "Answer", text: "Oui, si vos appareils le gèrent." },
    });
  });

  test("listing URLs: one per type and page, never ?page=1", () => {
    expect(blogListPath(null, 1)).toBe("blog");
    expect(blogListPath("guide", 1)).toBe("blog?type=guide");
    expect(blogListPath("guide", 3)).toBe("blog?type=guide&page=3");
    expect(blogListPath(null, 2)).toBe("blog?page=2");
  });
});
