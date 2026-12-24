import type { Metadata } from "next";
import { blogMetadata, BlogRoute } from "./blogRoute";

type Params = Promise<{ lang: string }>;

// Static (see ./blogRoute.tsx): the whole blog, page 1.
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return blogMetadata((await params).lang, null, 1);
}

export default async function Page({ params }: { params: Params }) {
  return <BlogRoute lang={(await params).lang} type={null} pageNumber={1} />;
}
