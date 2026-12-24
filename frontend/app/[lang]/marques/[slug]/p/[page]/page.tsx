import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { brandMetadata, BrandRoute } from "../../brandRoute";

type Params = Promise<{ lang: string; slug: string; page: string }>;

// Page 2+ of the brand page. Internal address: visitors and crawlers
// use /marques/<slug>?page=N, which proxy.ts rewrites here (see
// ../../brandRoute.tsx).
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
  return brandMetadata({ lang, slug }, pageNumberFrom(page));
}

export default async function Page({ params }: { params: Params }) {
  const { lang, slug, page } = await params;
  return <BrandRoute lang={lang} slug={slug} pageNumber={pageNumberFrom(page)} />;
}
