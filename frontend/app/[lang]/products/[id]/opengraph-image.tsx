import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getProduct, resolveMediaUrl } from "@/lib/api";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/getDictionary";
import { localizeProduct } from "@/lib/localize";
import { photoDataUri, shareCardName } from "@/lib/shareCard";
import type { Product } from "@/lib/types";

// The image shown when a product link is shared (WhatsApp, Facebook, X...):
// photo, brand, name, category and the delivery/payment facts, in the site's
// colours. File-based metadata takes priority over the page's own
// generateMetadata images, so this replaces the generic share image on every
// product page. Deliberately no price: link previews are cached by those apps
// for days, so a price drawn here would go stale after the next promo.

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const ORANGE = "#f39200";
const INK = "#111111";

type RouteParams = { lang: string; id: string };

// Name and category in the page language (see lib/localize.ts).
async function findProduct(idParam: string, lang: string): Promise<Product | null> {
  const id = parseInt(idParam, 10);
  if (Number.isNaN(id)) return null;
  const product = await getProduct(id).catch(() => null);
  return product ? localizeProduct(product, isLocale(lang) ? lang : "fr") : null;
}

// One image per product, with its name as alt text. No product (deleted,
// bad id) means no generated image: the page's default share image applies.
export async function generateImageMetadata({ params }: { params: RouteParams | Promise<RouteParams> }) {
  const { lang, id } = await params;
  const product = await findProduct(id, lang);
  if (!product) return [];
  return [{ id: "card", alt: `${product.name} — Shopitech`, size, contentType }];
}

export default async function Image({ params }: { params: Promise<RouteParams> }) {
  const { lang, id } = await params;
  const resolvedLang: Locale = isLocale(lang) ? lang : "fr";
  const { seo } = getDictionary(resolvedLang);

  const product = await findProduct(id, resolvedLang);
  const primaryImage = product ? (product.images.find((img) => img.is_primary) ?? product.images[0]) : undefined;

  // Literal paths on purpose: anything more dynamic makes Next trace the
  // whole project into the build. assets/ ships in the standalone build via
  // next.config.ts's outputFileTracingIncludes; public/ is copied by the
  // Dockerfile.
  const [regular, bold, wordmark, appIcon, photo] = await Promise.all([
    readFile(join(process.cwd(), "assets", "fonts", "Sora-Regular.ttf")),
    readFile(join(process.cwd(), "assets", "fonts", "Sora-Bold.ttf")),
    readFile(join(process.cwd(), "public", "logo-shopitech-primaire", "logoFichier 5version F.png"), "base64"),
    readFile(join(process.cwd(), "public", "icons", "icon-512.png"), "base64"),
    primaryImage ? photoDataUri(resolveMediaUrl(primaryImage.image_url)) : Promise.resolve(null),
  ]);

  const name = product ? shareCardName(product.name) : "Shopitech";

  const chip = (label: string) => (
    <div
      style={{
        display: "flex",
        fontSize: 22,
        fontWeight: 700,
        color: INK,
        background: "#fff4e0",
        border: `2px solid ${ORANGE}`,
        borderRadius: 999,
        padding: "8px 20px",
      }}
    >
      {label}
    </div>
  );

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#ffffff", fontFamily: "Sora" }}>
        <div style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 56px", gap: 48 }}>
          <div
            style={{
              width: 500,
              height: 500,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: photo ? "#ffffff" : "#fff4e0",
              border: "2px solid #eeeeee",
              borderRadius: 28,
              overflow: "hidden",
            }}
          >
            {photo ? (
              <img src={photo} width={496} height={496} alt="" />
            ) : (
              <img src={`data:image/png;base64,${appIcon}`} width={220} height={220} alt="" style={{ borderRadius: 40 }} />
            )}
          </div>

          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 18 }}>
            <img src={`data:image/png;base64,${wordmark}`} width={224} height={44} alt="" />
            {product?.brand && (
              <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: ORANGE, letterSpacing: 2, textTransform: "uppercase" }}>
                {product.brand.name}
              </div>
            )}
            {/* Long catalogue names ("Caméra IP Hikvision DS-2CD1043G0-I 4MP
                PoE...") step down a size so they stay within ~4 lines. */}
            <div style={{ display: "flex", fontSize: name.length > 45 ? 40 : 46, fontWeight: 700, color: INK, lineHeight: 1.15 }}>
              {name}
            </div>
            {product?.categories?.[0] && (
              <div style={{ display: "flex", fontSize: 26, color: "#555555" }}>{product.categories[0].name}</div>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 6 }}>
              {chip(seo.shareCard.delivery)}
              {chip(seo.shareCard.payment)}
            </div>
          </div>
        </div>
        <div
          style={{
            height: 70,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: ORANGE,
            color: "#ffffff",
            fontSize: 30,
            fontWeight: 700,
            letterSpacing: 1,
          }}
        >
          shopitech.cm
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Sora", data: regular, weight: 400, style: "normal" },
        { name: "Sora", data: bold, weight: 700, style: "normal" },
      ],
    }
  );
}
