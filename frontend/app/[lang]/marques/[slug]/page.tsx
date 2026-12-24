import type { Metadata } from "next";
import { brandMetadata, BrandRoute } from "./brandRoute";

type Params = Promise<{ lang: string; slug: string }>;

// Rendered on its first visit, then served from the cache (see
// ./brandRoute.tsx).
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return brandMetadata(await params, 1);
}

export default async function Page({ params }: { params: Params }) {
  const { lang, slug } = await params;
  return <BrandRoute lang={lang} slug={slug} pageNumber={1} />;
}
