import type { Metadata, Viewport } from "next";
import { Sora, Inter } from "next/font/google";
import { notFound } from "next/navigation";
import Script from "next/script";
import AppDownloadPromo from "@/components/AppDownloadPromo/AppDownloadPromo";
import PushNotificationRegistrar from "@/components/PushNotificationRegistrar/PushNotificationRegistrar";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar/ServiceWorkerRegistrar";
import StructuredData from "@/components/StructuredData/StructuredData";
import SupportButton from "@/components/SupportButton/SupportButton";
import ToastProvider from "@/components/ToastProvider/ToastProvider";
import ViewTransitionErrorSuppressor from "@/components/ViewTransitionErrorSuppressor/ViewTransitionErrorSuppressor";
import WhatsAppButton from "@/components/WhatsAppButton/WhatsAppButton";
import { isLocale } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/I18nProvider";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { defaultOgImage, SITE_NAME } from "@/lib/seo";
import { SITE_URL } from "@/lib/siteUrl";
import { organizationSchema, websiteSchema } from "@/lib/structuredData";
import "../globals.css";

// Sets the [data-theme] attribute before the stylesheet paints, so the page
// never flashes light-then-dark (or vice versa) on load. Can't import
// lib/theme.ts here — this has to run standalone, before any Next.js module
// executes — so the storage key and fallback logic are duplicated on
// purpose; keep both in sync if either changes.
const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem("shopitech-theme");
    var theme = stored === "light" || stored === "dark"
      ? stored
      : (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    document.documentElement.dataset.theme = theme;
  } catch (e) {}
})();
`;

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const resolvedLang = isLocale(lang) ? lang : "fr";

  return {
    metadataBase: new URL(SITE_URL),
    // Child routes (product/category/etc — see their own generateMetadata)
    // set title as a plain string, which fills "%s" here instead of
    // repeating "— Shopitech" everywhere. Pages that don't set their own
    // title fall back to `default`.
    title: {
      default: SITE_NAME,
      template: `%s — ${SITE_NAME}`,
    },
    description: getDictionary(resolvedLang).seo.homeDescription,
    // No `alternates` here on purpose: a canonical set at this level is
    // inherited by every page that doesn't set its own — which used to make
    // the login page, search results and "not found" pages all declare the
    // homepage as their canonical URL. Every indexable page sets its own
    // canonical + hreflang via pageMetadata() (lib/seo.ts); the rest have
    // none, which is correct for noindex pages.
    //
    // Fallback share data for pages without their own openGraph (account
    // pages, 404...). No og:url here for the same reason as above.
    openGraph: {
      siteName: SITE_NAME,
      type: "website",
      locale: resolvedLang === "fr" ? "fr_FR" : "en_US",
      images: [defaultOgImage(resolvedLang)],
    },
    manifest: "/manifest.json",
    // No explicit `icons` here on purpose: app/favicon.ico already makes
    // Next.js auto-emit the <link rel="icon"> tag by file convention (see
    // app-icons.md) — repeating the same path here used to add a second,
    // redundant <link rel="icon"> pointing at the exact same file.
    icons: {
      apple: "/icons/apple-touch-icon.png",
    },
  };
}

// Brand orange (matches the app icon's background — see
// public/manifest.json) so the Android address-bar/task-switcher chrome and
// the install splash screen aren't a jarring mismatch with the icon.
//
// viewportFit: "cover" is the other half of this: without it, iOS Safari
// never lets the page draw into the safe areas at all (notch/Dynamic Island
// up top, home-indicator strip at the bottom) — it reserves that space and
// fills it itself, which renders as a flat black bar the page has no
// control over (that's what showed up at the bottom of the auth screen).
// Every screen that needs to avoid those areas already does so correctly
// via env(safe-area-inset-*) (see AuthMobileFlow's .swipeHint/.formsHeader)
// — cover is what lets that padding do anything in the first place, instead
// of padding against a safe area the page was never allowed to enter.
export const viewport: Viewport = {
  themeColor: "#f39200",
  viewportFit: "cover",
};

export function generateStaticParams() {
  return [{ lang: "fr" }, { lang: "en" }];
}

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();

  return (
    <html
      lang={lang}
      className={`${sora.variable} ${inter.variable}`}
      // The anti-flash script (below) sets [data-theme] on this exact node
      // before hydration, imperatively, outside React's own render — React
      // otherwise flags that as a mismatch since this JSX never declares
      // data-theme itself. Same trade-off next-themes makes; theme.ts and
      // THEME_INIT_SCRIPT are the actual source of truth for the value.
      suppressHydrationWarning
    >
      <body>
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <StructuredData data={organizationSchema()} />
        <StructuredData data={websiteSchema(lang)} />
        <I18nProvider lang={lang}>
          {children}
          <WhatsAppButton />
          <SupportButton />
          <AppDownloadPromo />
          <ServiceWorkerRegistrar />
          <PushNotificationRegistrar />
          <ViewTransitionErrorSuppressor />
          <ToastProvider />
        </I18nProvider>
      </body>
    </html>
  );
}
