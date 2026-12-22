import { getProduct, resolveMediaUrl } from "@/lib/api";
import { toMerchantJpeg } from "@/lib/merchantImage";

// /feeds/images/{productId}/{imageId}.jpg — the JPEG copy of a product photo
// that the Merchant Center feed links to (lib/merchantFeed.ts), since
// Merchant Center doesn't accept the stored AVIF. Only photos of a product
// the shop actually shows: getProduct() 404s for hidden products, and the
// image id must belong to that product, so this can't be used to fetch
// arbitrary URLs.

const FETCH_TIMEOUT_MS = 10000;

function notFound() {
  return new Response("Not found", { status: 404 });
}

export async function GET(_request: Request, ctx: { params: Promise<{ productId: string; image: string }> }) {
  const { productId, image } = await ctx.params;
  const imageMatch = /^(\d+)\.jpg$/.exec(image);
  if (!/^\d+$/.test(productId) || !imageMatch) return notFound();

  const product = await getProduct(Number(productId)).catch(() => null);
  const imageId = Number(imageMatch[1]);
  const photo = product?.images.find((img) => img.id === imageId);
  if (!photo) return notFound();

  let jpeg: Buffer;
  try {
    const source = await fetch(resolveMediaUrl(photo.image_url), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!source.ok) return notFound();
    jpeg = await toMerchantJpeg(Buffer.from(await source.arrayBuffer()));
  } catch {
    return new Response("Image temporarily unavailable", { status: 503, headers: { "Retry-After": "600" } });
  }

  return new Response(new Uint8Array(jpeg), {
    headers: {
      "Content-Type": "image/jpeg",
      // A replaced photo gets a new id (so a new URL): this one never changes.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
