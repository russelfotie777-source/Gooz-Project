import type { NextConfig } from "next";
import legacyRedirects from "./lib/legacy-redirects.json";

// Derived from the same env var lib/api.ts uses (NEXT_PUBLIC_API_URL) so
// next/image is allowed to optimize product/banner/category/brand photos
// served from the Laravel backend, wherever that ends up being deployed.
const apiOrigin = new URL(
  (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8001/api/v1").replace(/\/api\/v1\/?$/, "")
);

const isDev = process.env.NODE_ENV !== "production";

// Once the backend's MEDIA_DISK is "s3" (see backend/.env.example), image_
// url/image/logo point at the bucket's own public URL (R2, S3, or any
// other S3-compatible host) instead of the backend's own /storage/** path
// — a completely different host next/image also needs to be told is safe
// to fetch from. Unset in dev by default (local disk doesn't need it);
// set NEXT_PUBLIC_MEDIA_URL to the same value as the backend's AWS_URL
// once that's live.
const mediaUrl = process.env.NEXT_PUBLIC_MEDIA_URL ? new URL(process.env.NEXT_PUBLIC_MEDIA_URL) : null;

// The Laravel backend bakes ITS OWN APP_URL into the absolute image_url/
// image/logo URLs it returns — in local dev that's always some loopback
// address (127.0.0.1:8001, or "localhost" with no port depending on
// backend/.env), completely independent of whatever NEXT_PUBLIC_API_URL is
// pointed at for the *browser's* sake (e.g. a devtunnels forward while
// testing on a phone). Both need to be in remotePatterns: the configured
// API origin (what lib/api.ts actually calls, and what prod really is), and
// — dev only — the backend's always-loopback real origin, since those two
// only happen to be the same value when nothing is being tunneled.
const remotePatterns: NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> = [
  {
    protocol: apiOrigin.protocol.replace(":", "") as "http" | "https",
    hostname: apiOrigin.hostname,
    port: apiOrigin.port,
    pathname: "/storage/**",
  },
];

if (isDev) {
  remotePatterns.push(
    { protocol: "http", hostname: "127.0.0.1", port: "8001", pathname: "/storage/**" },
    { protocol: "http", hostname: "localhost", pathname: "/storage/**" }
  );
}

if (mediaUrl) {
  remotePatterns.push({
    protocol: mediaUrl.protocol.replace(":", "") as "http" | "https",
    hostname: mediaUrl.hostname,
    port: mediaUrl.port,
    // Not /storage/** like the backend-served pattern above — the bucket
    // is flat (products/**, banners/**, categories/**, brands/**, ...) at
    // its root, there's no /storage prefix once files live there instead.
    pathname: "/**",
  });
}

// See app/robots.ts for the full reasoning — this deploy and the eventual
// production domain share the same build artifact, so indexing is gated by
// an env var rather than a host check. The header is a second layer on top
// of robots.txt/sitemap.xml: it's what actually stops a crawler that follows
// a link to a page (from an external site, a shared chat link, etc.)
// without ever reading robots.txt first.
const allowIndexing = process.env.NEXT_PUBLIC_ALLOW_INDEXING === "true";

const nextConfig: NextConfig = {
  ...(allowIndexing
    ? {}
    : {
        async headers() {
          return [
            {
              source: "/:path*",
              headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
            },
          ];
        },
      }),
  images: {
    // Next 16's built-in SSRF guard refuses to fetch an optimized image
    // from any host resolving to a private/loopback IP regardless of
    // remotePatterns matching it — only relevant in dev (the backend is a
    // real public domain in prod).
    dangerouslyAllowLocalIP: isDev,
    remotePatterns,
    // Every photo the backend stores is already resized (ImageResizer):
    // product photos 1200px wide at most (card thumbnails 400px), banners
    // and article covers 1600px, categories 800px. Next's default widths go
    // up to 3840px — each one more srcset entry (a ~200-character URL) in
    // the HTML of every image, for a file that can never be larger than its
    // source. Stopping at 1600 dropped a third of the homepage's markup.
    deviceSizes: [640, 828, 1080, 1600],
    imageSizes: [64, 96, 128, 256, 384],
    // Backend photos never change behind the same URL (a new upload gets a
    // new file name), so a resized copy can be kept for a month instead of
    // the default 4 hours: browsers re-download nothing on a return visit,
    // and the server re-encodes far less often.
    minimumCacheTTL: 2678400,
  },
  // Smaller, self-contained output for a containerized deploy — no effect
  // on `next dev`/`next start`.
  output: "standalone",
  // The product share card (app/[lang]/products/[id]/opengraph-image.tsx)
  // reads its Sora font files from assets/fonts at request time — a path
  // built at runtime, which Next's file tracing can't see on its own, so the
  // standalone build (Dockerfile) would ship without them.
  outputFileTracingIncludes: {
    "/[[]lang[]]/products/**": ["./assets/fonts/**/*"],
  },
  // One-time domain migration: shopitech.cm used to run an entirely
  // different site (WordPress/WooCommerce) with its own URL scheme
  // (/produit/{slug}/, /categorie-produit/{slug}/, /panier/, /mon-compte/,
  // ...). Those URLs are years-indexed in Google and may still be bookmarked
  // or shared — serving a 404 for all of them on cutover would both lose
  // that accumulated SEO ranking and break any link still in circulation.
  // lib/legacy-redirects.json maps each old URL (matched to its closest
  // equivalent product/category by name, or to the matching static page) to
  // its new /fr/... destination; 301 (permanent) so search engines transfer
  // the old pages' authority to the new ones instead of re-ranking from
  // zero. The few old URLs with no confident match, plus the old blog/tag/
  // author pages (demo filler content, never real editorial content — see
  // the migration notes), fall back to the shop listing or homepage rather
  // than a dead link. This block — and the whole file — can be deleted once
  // shopitech.cm's search traffic has fully settled on the new URLs (watch
  // Search Console's Coverage report; a few months is typical).
  async redirects() {
    return legacyRedirects;
  },
  experimental: {
    // Lets BottomNav's <ViewTransition name="bottom-nav-..."> wrappers
    // actually animate — every tab is its own page (Home/Boutique/Panier/
    // Notifications/Compte each render their own BottomNav instance), so a
    // plain CSS transition never has an old and a new element to animate
    // between; the browser's View Transitions API is what lets React
    // morph the old page's raised circle into the new page's one even
    // though they're two different DOM nodes across a real navigation.
    // Without browser support (or if this ever needs disabling), pages
    // just transition instantly, same as before this was enabled.
    viewTransition: true,
  },
};

export default nextConfig;
