import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { backendCatalogLookups, decideCatalogPath, NOT_FOUND_SEGMENT } from "@/lib/catalogGuard";
import { defaultLocale, isLocale, locales } from "@/lib/i18n/config";
import { listingPageRewrite, publicListingUrl } from "@/lib/listingPages";
import { isWordPressLeftover } from "@/lib/wordpressLeftovers";

// Next.js 16 renamed middleware.ts -> proxy.ts (see
// node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md).
// Every request without a /fr or /en prefix gets redirected to one, chosen
// from the Accept-Language header when possible, falling back to French.
function getLocale(request: NextRequest): string {
  const cookieLocale = request.cookies.get("shopitech-locale")?.value;
  if (cookieLocale && isLocale(cookieLocale)) return cookieLocale;

  const acceptLanguage = request.headers.get("accept-language");
  if (acceptLanguage) {
    const preferred = acceptLanguage.split(",").map((part) => part.split(";")[0].trim().slice(0, 2));
    const match = preferred.find((code) => isLocale(code));
    if (match) return match;
  }

  return defaultLocale;
}

// A full page load (a crawler, a link from Google, a refresh), as opposed to
// the app's own in-page navigations and prefetches. Next hides its RSC
// headers from proxy (see proxy.md, "RSC requests and rewrites"), but those
// fetches don't ask for HTML, while browsers and crawlers loading a page do.
// Only page loads go through the catalogue check: it's what search engines
// see, and it spares the backend a lookup per prefetched product card.
function isPageLoad(request: NextRequest): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  return (request.headers.get("accept") ?? "").includes("text/html");
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Old WordPress blog posts/archives: 410 Gone, shown with the site's
  // not-found page, instead of a redirect to /fr/... that would only 404.
  if (isWordPressLeftover(pathname)) {
    return NextResponse.rewrite(new URL(`/${defaultLocale}/${NOT_FOUND_SEGMENT}`, request.url), { status: 410 });
  }

  const pathnameHasLocale = locales.some(
    (locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`)
  );
  if (pathnameHasLocale) {
    const pageLoad = isPageLoad(request);

    // Static category/brand listings, see lib/listingPages.ts.
    const publicUrl = pageLoad ? publicListingUrl(pathname, request.nextUrl.search) : null;
    if (publicUrl) return NextResponse.redirect(new URL(publicUrl, request.url), 308);

    if (pageLoad) {
      // Removed products, unknown brands/categories: a real 404 (with the
      // site's not-found page), and old/short product URLs: a real 308 —
      // see lib/catalogGuard.ts for why the pages can't send those
      // themselves.
      const decision = await decideCatalogPath(pathname, request.nextUrl.search, backendCatalogLookups);
      if (decision.kind === "notFound") {
        return NextResponse.rewrite(new URL(`/${decision.lang}/${NOT_FOUND_SEGMENT}`, request.url), { status: 404 });
      }
      if (decision.kind === "redirect") {
        return NextResponse.redirect(new URL(decision.path, request.url), 308);
      }
    }

    // Page loads and in-app navigations alike (the listing's own pagination
    // links go through here too).
    const pageRewrite = listingPageRewrite(pathname, request.nextUrl.search);
    if (pageRewrite) return NextResponse.rewrite(new URL(pageRewrite, request.url));

    return NextResponse.next();
  }

  const locale = getLocale(request);
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // Skip _next, api routes, and files with an extension (icons, images,
    // manifest, etc.) served from public/.
    "/((?!_next|api|.*\\..*).*)",
  ],
};
