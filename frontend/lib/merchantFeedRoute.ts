import { getAllProducts } from "./api";
import type { Locale } from "./i18n/config";
import { buildMerchantFeed } from "./merchantFeed";

// Shared by app/feeds/google-merchant.xml and google-merchant-en.xml.
export async function merchantFeedResponse(lang: Locale): Promise<Response> {
  let products;
  try {
    products = await getAllProducts({ with_stock: true });
  } catch {
    // Never an empty feed when the API is down: Merchant Center would take
    // it as "every product removed" and drop them all. An error makes it
    // keep the last good fetch and try again later.
    return new Response("Feed temporarily unavailable", { status: 503, headers: { "Retry-After": "600" } });
  }

  return new Response(buildMerchantFeed(products, lang), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      // For Merchant Center, not a page for search results.
      "X-Robots-Tag": "noindex",
    },
  });
}
