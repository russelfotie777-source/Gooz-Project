import { productPath } from "./productUrl";
import type { Banner, BannerLocation } from "./types";

export interface BannerTarget {
  href: string;
  /** Another site: opened in a new tab, never locale-prefixed. */
  external: boolean;
}

/** Where a banner leads, or null for an image-only banner (link type
 *  "none", or a product link whose product is no longer online). */
export function bannerTarget(banner: Banner): BannerTarget | null {
  if (banner.link_type === "product") {
    return banner.product ? { href: productPath(banner.product), external: false } : null;
  }
  if (banner.link_type === "none" || !banner.link_url) return null;
  if (banner.link_type === "internal") return { href: banner.link_url, external: false };
  return { href: banner.link_url, external: true };
}

/** The banners of one slot, already sorted by position by the API. */
export function bannersAt(banners: Banner[], location: BannerLocation): Banner[] {
  return banners.filter((banner) => banner.location === location);
}
