import type { Metadata } from "next";
import AboutUsPage from "@/components/AboutUsPage/AboutUsPage";
import AboutUsDesktop from "@/components/AboutUsPage/AboutUsDesktop";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { ABOUT_US } from "@/lib/legal/aboutUs";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  return pageMetadata({
    lang: resolvedLang,
    path: "a-propos",
    title: ABOUT_US[resolvedLang].title,
    description: getDictionary(resolvedLang).seo.pageDescriptions.about,
  });
}

export default function Page() {
  return (
    <>
      <AboutUsPage />
      <AboutUsDesktop />
    </>
  );
}
