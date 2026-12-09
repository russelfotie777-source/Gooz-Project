import sharp from "sharp";

// Helpers for the product share card (app/[lang]/products/[id]/
// opengraph-image.tsx): the 1200x630 image WhatsApp/Facebook/X show when a
// product link is shared. Server-side only (sharp is a native module).

// Room for ~3 lines at the card's title size; longer names get cut on a word
// boundary rather than mid-word or overflowing the card.
export function shareCardName(name: string, max = 80): string {
  const flat = name.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

const PHOTO_BOX = 500;
const FETCH_TIMEOUT_MS = 5000;

// Product photos are stored as AVIF (see backend ImageResizer), which the
// share-card renderer (satori/resvg) can't decode — so the photo is fetched
// here and re-encoded to JPEG with sharp first, already fitted to the card's
// photo box. Any failure (timeout, 404, corrupt file) returns null and the
// card simply shows without a photo: a share preview must never fail.
export async function photoDataUri(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    const jpeg = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(PHOTO_BOX, PHOTO_BOX, { fit: "contain", background: "#ffffff" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}
