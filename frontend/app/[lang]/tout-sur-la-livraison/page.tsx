import type { Metadata } from "next";
import AllAboutDeliveryPage from "@/components/AllAboutDeliveryPage/AllAboutDeliveryPage";
import AllAboutDeliveryDesktop from "@/components/AllAboutDeliveryPage/AllAboutDeliveryDesktop";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { ALL_ABOUT_DELIVERY } from "@/lib/legal/allAboutDelivery";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  return pageMetadata({
    lang: resolvedLang,
    path: "tout-sur-la-livraison",
    title: ALL_ABOUT_DELIVERY[resolvedLang].title,
    description: getDictionary(resolvedLang).seo.pageDescriptions.allAboutDelivery,
  });
}

export default function Page() {
  return (
    <>
      <AllAboutDeliveryPage />
      <AllAboutDeliveryDesktop />
    </>
  );
}
