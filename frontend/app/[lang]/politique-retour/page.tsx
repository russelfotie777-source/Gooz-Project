import type { Metadata } from "next";
import ReturnPolicyPage from "@/components/ReturnPolicyPage/ReturnPolicyPage";
import ReturnPolicyDesktop from "@/components/ReturnPolicyPage/ReturnPolicyDesktop";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { RETURN_POLICY } from "@/lib/legal/returnPolicy";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  return pageMetadata({
    lang: resolvedLang,
    path: "politique-retour",
    title: RETURN_POLICY[resolvedLang].title,
    description: getDictionary(resolvedLang).seo.pageDescriptions.returns,
  });
}

export default function Page() {
  return (
    <>
      <ReturnPolicyPage />
      <ReturnPolicyDesktop />
    </>
  );
}
