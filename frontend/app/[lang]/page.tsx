import type { Metadata } from "next";
import HomePage from "@/components/HomePage/HomePage";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { pageMetadata } from "@/lib/seo";

// Absolute title: the homepage is the one page whose title shouldn't be
// "<x> — Shopitech", and plain "Shopitech" (the layout's default) carries no
// keyword at all — this is what shows up as the blue link in Google.
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";
  const { seo } = getDictionary(resolvedLang);

  return pageMetadata({
    lang: resolvedLang,
    path: "",
    title: { absolute: seo.homeTitle },
    description: seo.homeDescription,
  });
}

// The homepage used to read ?page= for its paginated catalogue; that
// catalogue is gone (replaced by curated rows — see HomePage), so a legacy
// /?page=2 link just renders the homepage, whose canonical is plain "/".
export default async function Home({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  return <HomePage lang={isLocale(lang) ? lang : "fr"} />;
}
