import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BlogArticlePage from "@/components/BlogPage/BlogArticlePage";
import StructuredData from "@/components/StructuredData/StructuredData";
import { getArticle, getArticlesPage, resolveMediaUrl } from "@/lib/api";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { availableLocales, localizeArticle } from "@/lib/localize";
import { markdownText } from "@/lib/markdown";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { localizedPath, metaDescription, pageMetadata } from "@/lib/seo";
import { SITE_URL } from "@/lib/siteUrl";
import { articleSchema, blogBreadcrumb, faqSchema } from "@/lib/structuredData";
import type { Article } from "@/lib/types";

type Params = Promise<{ lang: string; slug: string }>;

const RELATED_COUNT = 3;

// Snippet text: the description written for Google, else the summary, else
// the start of the article.
function description(article: Article): string {
  return metaDescription(article.meta_description || article.excerpt || markdownText(article.content));
}

async function loadArticle(slug: string, lang: Locale) {
  const article = await getArticle(slug);
  return article ? { article: localizeArticle(article, lang) } : null;
}

// Static (ISR): each article is rendered on its first visit, then served
// from the cache — refreshed every 60 s at most, and right away when the
// admin edits it (revalidateTag "articles").
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { lang, slug } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  let loaded: Awaited<ReturnType<typeof loadArticle>>;
  try {
    loaded = await loadArticle(slug, resolvedLang);
  } catch {
    // Backend unreachable: no metadata, never a 404 for a real article.
    return {};
  }
  if (!loaded) notFound();
  const { article } = loaded;

  return pageMetadata({
    lang: resolvedLang,
    path: `blog/${article.slug}`,
    title: article.title,
    description: description(article),
    images: article.cover_image ? [{ url: resolveMediaUrl(article.cover_image), alt: article.title }] : undefined,
    // English URL of an article still only in French: canonical = French page.
    available: availableLocales(article.is_translated),
  });
}

export default async function Page({ params }: { params: Params }) {
  const { lang, slug } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  const loaded = await loadArticle(slug, resolvedLang);
  if (!loaded) notFound();
  const { article } = loaded;

  // Same type first, then the latest of any type to fill the row.
  const [sameType, latest] = await Promise.all([
    getArticlesPage({ type: article.type, per_page: RELATED_COUNT + 1 }).catch(() => null),
    getArticlesPage({ per_page: RELATED_COUNT + 1 }).catch(() => null),
  ]);
  const related = [...(sameType?.articles ?? []), ...(latest?.articles ?? [])]
    .filter((item, index, all) => item.id !== article.id && all.findIndex((other) => other.id === item.id) === index)
    .slice(0, RELATED_COUNT)
    .map((item) => localizeArticle(item, resolvedLang));

  const frenchOnly = resolvedLang === "en" && !article.is_translated;
  const pageLang = frenchOnly ? "fr" : resolvedLang;
  const url = `${SITE_URL}${localizedPath(pageLang, `blog/${article.slug}`)}`;
  const blog = getDictionary(resolvedLang).blog;

  return (
    <>
      <StructuredData data={blogBreadcrumb(resolvedLang, blog.breadcrumb, { title: article.title, url })} />
      <StructuredData
        data={articleSchema(article, {
          url,
          description: description(article),
          lang: pageLang,
          wordCount: markdownText(article.content).split(/\s+/).filter(Boolean).length,
        })}
      />
      {article.faq.length > 0 && <StructuredData data={faqSchema(article.faq)} />}
      <BlogArticlePage lang={resolvedLang} article={article} related={related} frenchOnly={frenchOnly} />
    </>
  );
}
