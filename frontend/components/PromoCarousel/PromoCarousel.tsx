"use client";

import { useEffect, useRef, useState } from "react";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import { BannerLink, BannerPicture } from "@/components/BannerImage/BannerImage";
import type { Banner } from "@/lib/types";
import styles from "./PromoCarousel.module.css";

const INTERVAL_MS = 4500;
const SWIPE_PX = 40;

// Homepage promo block between "Recommandé pour vous" and "Méga offres":
// an auto-advancing slide carousel (pauses on hover/focus, swipeable,
// progress-filled dots) next to a fixed side panel meant for a GIF.
// Creatives and links are managed in the admin (Bannières: home_promo for
// the slides, home_promo_side for the panel).
export default function PromoCarousel({ slides, side }: { slides: Banner[]; side?: Banner }) {
  const dict = useDictionary();
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const autoplay = count > 1 && !paused && !reducedMotion;

  useEffect(() => {
    if (!autoplay) return;
    // Restarted on every index change, so a manual click gives the new
    // slide a full interval (and its dot's progress bar restarts in sync).
    const id = window.setTimeout(() => setIndex((i) => (i + 1) % count), INTERVAL_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, index, count]);

  function go(delta: number) {
    setIndex((i) => (i + delta + count) % count);
  }

  // The side panel takes the carousel's height: it can't stand alone.
  if (count === 0) return null;

  return (
    <section
      className={`${styles.promo} ${side ? "" : styles.single}`}
      aria-roledescription="carousel"
      aria-label="Promotions"
    >
      <div
        className={styles.main}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(dx) > SWIPE_PX) go(dx < 0 ? 1 : -1);
        }}
      >
        <div className={styles.track} style={{ transform: `translateX(-${index * 100}%)` }}>
          {slides.map((slide, i) => (
            <BannerLink
              key={slide.id}
              banner={slide}
              className={styles.slide}
              aria-hidden={i !== index}
              tabIndex={i === index ? undefined : -1}
            >
              <BannerPicture
                banner={slide}
                width={1200}
                height={400}
                loading={i === 0 ? "eager" : "lazy"}
                draggable={false}
                className={styles.slideImage}
              />
            </BannerLink>
          ))}
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              className={`${styles.arrow} ${styles.arrowPrev}`}
              aria-label={dict.common.previous}
              onClick={() => go(-1)}
            >
              <Chevron flipped />
            </button>
            <button
              type="button"
              className={`${styles.arrow} ${styles.arrowNext}`}
              aria-label={dict.common.next}
              onClick={() => go(1)}
            >
              <Chevron />
            </button>

            <div className={styles.dots}>
              {slides.map((slide, i) => (
                <button
                  key={slide.id}
                  type="button"
                  className={`${styles.dot} ${i === index ? styles.dotActive : ""}`}
                  aria-label={dict.home.heroSlide(i + 1)}
                  aria-current={i === index}
                  onClick={() => setIndex(i)}
                >
                  {i === index && autoplay && (
                    <span key={index} className={styles.dotFill} style={{ animationDuration: `${INTERVAL_MS}ms` }} />
                  )}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {side && (
        <BannerLink banner={side} className={styles.side}>
          <BannerPicture banner={side} width={600} height={660} className={styles.sideImage} />
        </BannerLink>
      )}
    </section>
  );
}

function Chevron({ flipped = false }: { flipped?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      aria-hidden="true"
      style={flipped ? { transform: "rotate(180deg)" } : undefined}
    >
      <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
