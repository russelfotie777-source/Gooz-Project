import type { AnchorHTMLAttributes, ReactNode } from "react";
import { resolveMediaUrl } from "@/lib/api";
import { bannerTarget } from "@/lib/bannerLink";
import LocaleLink from "@/lib/i18n/LocaleLink";
import type { Banner } from "@/lib/types";

// Shared by every admin-managed image banner of the site (see
// Admin\BannerController and Banner::LOCATIONS): the link the admin chose
// around the image, and the optional phone-sized image.

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "children"> & {
  banner: Banner;
  children: ReactNode;
};

/** The banner's link (internal page, product, other site) — or a plain
 *  div when it has none, so the layout classes still apply. */
export function BannerLink({ banner, children, className, ...rest }: LinkProps) {
  const target = bannerTarget(banner);

  if (!target) {
    return (
      <div className={className} aria-hidden={rest["aria-hidden"]}>
        {children}
      </div>
    );
  }

  if (target.external) {
    return (
      <a href={target.href} target="_blank" rel="noopener noreferrer" className={className} {...rest}>
        {children}
      </a>
    );
  }

  return (
    <LocaleLink href={target.href} className={className} {...rest}>
      {children}
    </LocaleLink>
  );
}

interface PictureProps {
  banner: Banner;
  className?: string;
  /** The slot's nominal size: reserves the space before the image loads. */
  width?: number;
  height?: number;
  loading?: "lazy" | "eager";
  draggable?: boolean;
}

/** Phones (<640px) get the banner's mobile image when it has one. */
export function BannerPicture({ banner, className, width, height, loading = "lazy", draggable }: PictureProps) {
  return (
    <picture>
      {banner.mobile_image && <source media="(max-width: 639px)" srcSet={resolveMediaUrl(banner.mobile_image)} />}
      <img
        src={resolveMediaUrl(banner.image)}
        alt={banner.title}
        width={width}
        height={height}
        loading={loading}
        decoding="async"
        draggable={draggable}
        className={className}
      />
    </picture>
  );
}
