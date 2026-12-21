"use client";

import { useEffect, useRef } from "react";
import { BannerLink, BannerPicture } from "@/components/BannerImage/BannerImage";
import type { Banner } from "@/lib/types";
import styles from "./HeroCardCarousel.module.css";

const AUTO_ADVANCE_MS = 3500;
// Swiping is how someone actually browses this carousel — if autoplay kept
// firing mid-gesture it would fight (and visibly stutter against) their own
// scroll. Any touch/wheel interaction holds autoplay off for this long
// before it resumes, rather than snapping back immediately.
const PAUSE_AFTER_INTERACTION_MS = 5000;

interface HeroCardCarouselProps {
  /** Admin-managed: the phone cards (location "homepage_mobile") first,
   *  then the desktop carousel's banners (location "homepage"). */
  banners: Banner[];
}

// Mobile-only (see the max-width rule below) — matches noon.com's mobile
// hero: several full-bleed promo cards, each a single flat image (no
// separately rendered title/CTA — the creative already has everything
// baked in, confirmed against noon's own cards), laid out as a horizontally
// swipeable, center-snapping carousel where the active card sits centered
// with its neighbors peeking in on both sides. Desktop keeps HeroBanner
// exactly as it was — see HeroSection.module.css, which hides .heroWrapper
// (HeroBanner's wrapper) below 1024px and this component's own wrapper
// above it, instead of either component touching the other's markup.

export default function HeroCardCarousel({ banners }: HeroCardCarouselProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const pausedUntilRef = useRef(0);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const timer = window.setInterval(() => {
      if (Date.now() < pausedUntilRef.current) return;

      const firstCard = track.firstElementChild as HTMLElement | null;
      if (!firstCard) return;

      // Measured off the real DOM (card width + the track's own gap) rather
      // than duplicating .card's 220px/.track's 12px as constants here —
      // this stays correct even if the CSS changes.
      const gap = parseFloat(getComputedStyle(track).columnGap || "0");
      const step = firstCard.getBoundingClientRect().width + gap;
      const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 1;

      track.scrollTo({ left: atEnd ? 0 : track.scrollLeft + step, behavior: "smooth" });
    }, AUTO_ADVANCE_MS);

    return () => window.clearInterval(timer);
  }, []);

  function pauseAutoplay() {
    pausedUntilRef.current = Date.now() + PAUSE_AFTER_INTERACTION_MS;
  }

  if (banners.length === 0) return null;

  return (
    <div className={styles.track} ref={trackRef} onPointerDown={pauseAutoplay} onWheel={pauseAutoplay}>
      {banners.map((banner, i) => (
        <BannerLink banner={banner} className={styles.card} key={banner.id}>
          <BannerPicture banner={banner} loading={i < 2 ? "eager" : "lazy"} className={styles.cardImage} />
        </BannerLink>
      ))}
    </div>
  );
}
