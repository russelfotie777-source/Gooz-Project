import sharp from "sharp";

// JPEG copy of a product photo for Google Merchant Center, which doesn't
// accept AVIF (the format photos are stored in — see backend ImageResizer).
// Server-side only (sharp is a native module). Photos are 1024-1200px today:
// kept at their size, only capped so an oversized upload stays well under
// Merchant Center's 16 MB limit. Transparent areas become white, as on the
// site.
const MAX_SIDE = 2000;

export async function toMerchantJpeg(source: Buffer): Promise<Buffer> {
  return sharp(source)
    .rotate()
    .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}
