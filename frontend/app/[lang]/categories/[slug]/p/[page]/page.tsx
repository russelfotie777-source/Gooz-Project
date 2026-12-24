import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { categoryMetadata, CategoryRoute } from "../../categoryRoute";

type Params = Promise<{ lang: string; slug: string; page: string }>;

// Page 2+ of the category page. Internal address: visitors and crawlers
// use /categories/<slug>?page=N, which proxy.ts rewrites here (see
// ../../categoryRoute.tsx).
function pageNumberFrom(raw: string): number {
  const pageNumber = Number(raw);
  if (!Number.isInteger(pageNumber) || pageNumber < 2) notFound();
  return pageNumber;
}

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { lang, slug, page } = await params;
  return categoryMetadata({ lang, slug }, pageNumberFrom(page));
}

export default async function Page({ params }: { params: Params }) {
  const { lang, slug, page } = await params;
  return <CategoryRoute lang={lang} slug={slug} pageNumber={pageNumberFrom(page)} />;
}
