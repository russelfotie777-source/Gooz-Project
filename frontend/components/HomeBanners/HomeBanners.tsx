import { BannerLink, BannerPicture } from "@/components/BannerImage/BannerImage";
import type { Banner } from "@/lib/types";
import styles from "./HomeBanners.module.css";

// Marketing banners between the homepage's product rows — managed in the
// admin (Bannières: home_strip, home_wide, home_deal). An empty slot
// renders nothing.

function HomeBanner({ banner, className, width, height }: {
  banner: Banner;
  className?: string;
  width: number;
  height: number;
}) {
  return (
    <BannerLink banner={banner} className={`${styles.banner} ${className ?? ""}`}>
      <BannerPicture banner={banner} width={width} height={height} className={styles.image} />
    </BannerLink>
  );
}

/** id="catalogue": the hero CTA and the mystery-box fallback link here —
 *  kept as an empty anchor when the slot has no banner. */
export function StripBanners({ banners }: { banners: Banner[] }) {
  if (banners.length === 0) return <div id="catalogue" />;

  return (
    <section className={styles.strips} id="catalogue" aria-label="Promotions">
      {banners.map((banner) => (
        <HomeBanner key={banner.id} banner={banner} className={styles.strip} width={600} height={220} />
      ))}
    </section>
  );
}

export function WideBanner({ banners }: { banners: Banner[] }) {
  return (
    <>
      {banners.map((banner) => (
        <HomeBanner key={banner.id} banner={banner} className={styles.wide} width={1600} height={220} />
      ))}
    </>
  );
}

export function DealBanners({ banners }: { banners: Banner[] }) {
  if (banners.length === 0) return null;

  return (
    <section className={styles.deals} aria-label="Offres">
      {banners.map((banner) => (
        <HomeBanner key={banner.id} banner={banner} width={900} height={300} />
      ))}
    </section>
  );
}
