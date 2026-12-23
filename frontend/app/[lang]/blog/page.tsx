import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BlogPage from "@/components/BlogPage/BlogPage";
import StructuredData from "@/components/StructuredData/StructuredData";
import { blogListPath, isArticleType } from "@/components/BlogPage/blogFormat";
import { getArticlesPage } from "@/lib/api";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { localizeArticle } from "@/lib/localize";
import { parsePageParam } from "@/lib/pagination";
import { pageMetadata } from "@/lib/seo";
import { blogBreadcrumb } from "@/lib/structuredData";

const PER_PAGE = 12;

type Params = Promise<{ lang: string }>;
type SearchParams = Promise<{ type?: string; page?: string }>;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { lang } = await params;
  const { type: typeParam, page } = await searchParams;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";
  const type = isArticleType(typeParam) ? typeParam : null;
  const pageNumber = parsePageParam(page);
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
export default async function Page({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { lang } = await params;
  const { type: typeParam, page } = await searchParams;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";
  const type = isArticleType(typeParam) ? typeParam : null;
  const pageNumber = parsePageParam(page);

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
