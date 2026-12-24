import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isArticleType } from "@/components/BlogPage/blogFormat";
import { ALL_ARTICLE_TYPES } from "@/lib/listingPages";
import type { ArticleType } from "@/lib/types";
import { blogMetadata, BlogRoute } from "../../../blogRoute";

type Params = Promise<{ lang: string; type: string; page: string }>;

// A type filter and/or page 2+ of the blog. Internal address: visitors and
// crawlers use /blog?type=…&page=…, which proxy.ts rewrites here (see
// ../../../blogRoute.tsx). Anything else than what that rewrite produces
// is a 404, so no second URL for the same listing can be indexed.
function filterFrom(rawType: string, rawPage: string): { type: ArticleType | null; pageNumber: number } {
  const pageNumber = Number(rawPage);
  const type = isArticleType(rawType) ? rawType : null;
  if (!Number.isInteger(pageNumber) || pageNumber < 1) notFound();
  if (!type && rawType !== ALL_ARTICLE_TYPES) notFound();
  if (!type && pageNumber === 1) notFound();
  return { type, pageNumber };
}

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { lang, type, page } = await params;
  const filter = filterFrom(type, page);
  return blogMetadata(lang, filter.type, filter.pageNumber);
}

export default async function Page({ params }: { params: Params }) {
  const { lang, type, page } = await params;
  const filter = filterFrom(type, page);
  return <BlogRoute lang={lang} type={filter.type} pageNumber={filter.pageNumber} />;
}
