// Shared by the blog listing's two routes, both static (ISR): ./page.tsx
// for the whole blog's page 1, ./f/[type]/[page]/page.tsx for a type filter
// and/or page 2+ — which visitors reach as /blog?type=…&page=…, rewritten
// by proxy.ts (lib/listingPages.ts). Reading those parameters in the page
// itself made every visit a full server render.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BlogPage from "@/components/BlogPage/BlogPage";
import StructuredData from "@/components/StructuredData/StructuredData";
import { blogListPath } from "@/components/BlogPage/blogFormat";
import { getArticlesPage } from "@/lib/api";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { localizeArticle } from "@/lib/localize";
import { pageMetadata } from "@/lib/seo";
import { blogBreadcrumb } from "@/lib/structuredData";
import type { ArticleType } from "@/lib/types";

const PER_PAGE = 12;

export function blogMetadata(lang: string, type: ArticleType | null, pageNumber: number): Metadata {
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";
  const { blog, seo } = getDictionary(resolvedLang);
  const pageLabel = pageNumber > 1 ? ` — ${seo.pageNumber(pageNumber)}` : "";

  return pageMetadata({
    lang: resolvedLang,
    path: blogListPath(type, pageNumber),
    title: `${type ? blog.types[type] : blog.title}${pageLabel}`,
    description: type ? blog.typeDescriptions[type] : blog.description,
  });
}

// The blog (admin > Blog): tips, buying guides and news.
export async function BlogRoute({ lang, type, pageNumber }: { lang: string; type: ArticleType | null; pageNumber: number }) {
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  const result = await getArticlesPage({ page: pageNumber, per_page: PER_PAGE, type: type ?? undefined }).catch(() => null);
  // A page past the last one: nothing to index there.
  if (result && pageNumber > 1 && result.articles.length === 0) notFound();

  const blog = getDictionary(resolvedLang).blog;

  return (
    <>
      <StructuredData data={blogBreadcrumb(resolvedLang, blog.breadcrumb)} />
      <BlogPage
        lang={resolvedLang}
        articles={(result?.articles ?? []).map((article) => localizeArticle(article, resolvedLang))}
        type={type}
        page={pageNumber}
        lastPage={result?.lastPage ?? 1}
      />
    </>
  );
}
