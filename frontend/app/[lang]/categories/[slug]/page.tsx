import type { Metadata } from "next";
import { categoryMetadata, CategoryRoute } from "./categoryRoute";

type Params = Promise<{ lang: string; slug: string }>;

// Rendered on its first visit, then served from the cache (see
// ./categoryRoute.tsx).
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return categoryMetadata(await params, 1);
}

export default async function Page({ params }: { params: Params }) {
  const { lang, slug } = await params;
  return <CategoryRoute lang={lang} slug={slug} pageNumber={1} />;
}
