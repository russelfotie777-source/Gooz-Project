import { BannerLink, BannerPicture } from "@/components/BannerImage/BannerImage";
import type { Banner } from "@/lib/types";
import styles from "./PromoBanner.module.css";

// Bottom ad banner of the homepage and the category pages (Figma desktop
// node 907:1490) — admin slot "promo_banner". Nothing when it's empty.
export default function PromoBanner({ banners }: { banners: Banner[] }) {
  if (banners.length === 0) return null;

  return (
    <>
      {banners.map((banner) => (
        <BannerLink key={banner.id} banner={banner} className={styles.wrapper}>
          <BannerPicture banner={banner} className={styles.image} />
        </BannerLink>
      ))}
    </>
  );
}
