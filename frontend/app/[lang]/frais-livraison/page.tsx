import type { Metadata } from "next";
import DeliveryFeesPage from "@/components/DeliveryFeesPage/DeliveryFeesPage";
import DeliveryFeesDesktop from "@/components/DeliveryFeesPage/DeliveryFeesDesktop";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { DELIVERY_FEES } from "@/lib/legal/deliveryFees";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";

  return pageMetadata({
    lang: resolvedLang,
    path: "frais-livraison",
    title: DELIVERY_FEES[resolvedLang].title,
    description: getDictionary(resolvedLang).seo.pageDescriptions.deliveryFees,
  });
}

export default function Page() {
  return (
    <>
      <DeliveryFeesPage />
      <DeliveryFeesDesktop />
    </>
  );
}
