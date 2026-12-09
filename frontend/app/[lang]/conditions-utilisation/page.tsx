import type { Metadata } from "next";
import TermsOfUsePage from "@/components/TermsOfUsePage/TermsOfUsePage";
import TermsOfUseDesktop from "@/components/TermsOfUsePage/TermsOfUseDesktop";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { TERMS_OF_USE } from "@/lib/legal/termsOfUse";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  return pageMetadata({
    lang: resolvedLang,
    path: "conditions-utilisation",
    title: TERMS_OF_USE[resolvedLang].title,
    description: getDictionary(resolvedLang).seo.pageDescriptions.termsOfUse,
  });
}

export default function Page() {
  return (
    <>
      <TermsOfUsePage />
      <TermsOfUseDesktop />
    </>
  );
}
