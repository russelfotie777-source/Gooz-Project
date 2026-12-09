import type { Metadata } from "next";
import PrivacyPolicyPage from "@/components/PrivacyPolicyPage/PrivacyPolicyPage";
import PrivacyPolicyDesktop from "@/components/PrivacyPolicyPage/PrivacyPolicyDesktop";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { PRIVACY_POLICY } from "@/lib/legal/privacyPolicy";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  return pageMetadata({
    lang: resolvedLang,
    path: "politique-confidentialite",
    title: PRIVACY_POLICY[resolvedLang].title,
    description: getDictionary(resolvedLang).seo.pageDescriptions.privacy,
  });
}

export default function Page() {
  return (
    <>
      <PrivacyPolicyPage />
      <PrivacyPolicyDesktop />
    </>
  );
}
