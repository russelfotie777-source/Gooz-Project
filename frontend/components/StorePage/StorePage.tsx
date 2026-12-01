"use client";

import { useEffect, useRef, useState } from "react";
import Header from "@/components/Header/Header";
import BottomNav from "@/components/BottomNav/BottomNav";
import Footer from "@/components/Footer/Footer";
import ProductCard from "@/components/ProductCard/ProductCard";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import type { Product } from "@/lib/types";
import styles from "./StorePage.module.css";

interface StorePageProps {
  products: Product[];
}

// How many cards render up front (server AND first client paint) — the
// catalogue this page pulls from can run into the hundreds, and rendering
// every one of them (each a full ProductCard: swipeable image gallery,
// wishlist state, add-to-cart button...) in one pass is what was making the
// page slow to open. Revealing more as the shopper actually scrolls down to
// them keeps the first paint cheap regardless of how big the catalogue is.
const INITIAL_BATCH = 16;
const BATCH_SIZE = 16;

// Matches this component's own CSS breakpoints (see .module.css) — kept in
// sync by hand since the column *count* has to be known in JS (for
// distributeColumns below), not just expressed in CSS.
const COLUMN_BREAKPOINTS: [minWidth: number, columns: number][] = [
  [1024, 5],
  [640, 3],
  [0, 2],
];

function columnCountForWidth(width: number): number {
  for (const [minWidth, columns] of COLUMN_BREAKPOINTS) {
    if (width >= minWidth) return columns;
  }
  return 2;
}

// Real masonry (via CSS `columns: N`) fills one column completely before
// spilling into the next — on a long list that meant the first dozen-plus
// products all stacked in a single column with no stagger at all, and the
// interleaved, uneven-height look only showed up once the second column
// finally started. Splitting the list into N arrays by hand and laying each
// one out in its own flex column makes every product take its turn across
// columns from the very first row instead.
function distributeColumns<T>(items: T[], columnCount: number): T[][] {
  const columns: T[][] = Array.from({ length: columnCount }, () => []);
  items.forEach((item, index) => columns[index % columnCount].push(item));
  return columns;
}

// The shuffle is per SESSION, not per visit: one random seed is drawn the
// first time this page opens in a tab (or the installed PWA) and kept in
// sessionStorage, so going into a product and coming back lands on the same
// order — and the same scroll position — instead of a brand new shuffle.
// sessionStorage dies with the tab/app, so the next launch gets a fresh
// seed; SESSION_TTL_MS also expires it after a long idle period, for a PWA
// left open in the background for days.
const SESSION_KEY = "gooz:store-session";
const SESSION_TTL_MS = 30 * 60 * 1000;

interface StoreSession {
  seed: number;
  visibleCount: number;
  scrollY: number;
  touchedAt: number;
}

function readSession(): StoreSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as StoreSession;
    if (typeof session.seed !== "number" || Date.now() - session.touchedAt > SESSION_TTL_MS) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

function writeSession(session: Omit<StoreSession, "touchedAt">) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, touchedAt: Date.now() }));
  } catch {
    // Private mode / storage full — the page still works, just without
    // keeping its order across navigations.
  }
}

// mulberry32 — tiny seeded PRNG, so the same seed always replays the exact
// same shuffle.
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sorted by id first so the result depends only on the seed and the set of
// products, not on whatever order the API happened to return them in.
function shuffled(items: Product[], seed: number): Product[] {
  const random = seededRandom(seed);
  const copy = [...items].sort((a, b) => a.id - b.id);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Reached from the mobile bottom nav's "store" slot — a browse-everything
// page, deliberately not another filterable/sortable grid like Catalogue/
// CategoryResults: every session should feel like rummaging through the
// full shop in a different order, not a predictable list.
//
// Starts in the exact order the server sent (so hydration has nothing to
// mismatch) and is reshuffled right after mount. Shuffling in the Server
// Component would land every visitor on the SAME order for as long as that
// request stays cached (see page.tsx's own comment) — only a shuffle that
// runs in each visitor's own browser gives each of them their own order.
export default function StorePage({ products }: StorePageProps) {
  const dict = useDictionary();
  const [ordered, setOrdered] = useState(products);
  const [visibleCount, setVisibleCount] = useState(INITIAL_BATCH);
  const [columnCount, setColumnCount] = useState(2);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const seedRef = useRef<number | null>(null);
  // Scroll position to jump back to once the restored cards are rendered;
  // while it's pending, scroll events must not overwrite the saved value.
  const pendingScrollRef = useRef<number | null>(null);

  useEffect(() => {
    const saved = readSession();
    const seed = saved?.seed ?? Math.floor(Math.random() * 4294967296);
    seedRef.current = seed;
    setOrdered(shuffled(products, seed));
    if (saved) {
      setVisibleCount(Math.max(INITIAL_BATCH, saved.visibleCount));
      pendingScrollRef.current = saved.scrollY;
    }
    writeSession({
      seed,
      visibleCount: saved?.visibleCount ?? INITIAL_BATCH,
      scrollY: saved?.scrollY ?? 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Back from a product: restore the scroll position once the cards that
  // were loaded before are rendered again. Re-applied once more a bit later
  // in case images settling changed the layout height in between.
  useEffect(() => {
    const target = pendingScrollRef.current;
    if (target === null || seedRef.current === null) return;
    const frame = requestAnimationFrame(() => window.scrollTo(0, target));
    const timer = window.setTimeout(() => {
      window.scrollTo(0, target);
      pendingScrollRef.current = null;
    }, 300);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [ordered, visibleCount]);

  // Keeps the session's position up to date (throttled) so it's already
  // saved by the time the shopper taps a product and this page unmounts.
  useEffect(() => {
    let timer: number | undefined;
    function save() {
      timer = undefined;
      if (seedRef.current === null || pendingScrollRef.current !== null) return;
      writeSession({ seed: seedRef.current, visibleCount, scrollY: window.scrollY });
    }
    function handleScroll() {
      if (timer === undefined) timer = window.setTimeout(save, 200);
    }
    save();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [visibleCount]);

  useEffect(() => {
    function updateColumnCount() {
      setColumnCount(columnCountForWidth(window.innerWidth));
    }
    updateColumnCount();
    window.addEventListener("resize", updateColumnCount);
    return () => window.removeEventListener("resize", updateColumnCount);
  }, []);

  // Mobile-only (see .scrollTopButton) — the global ScrollToTopButton in
  // Footer is desktop-only everywhere else (BottomNav already sits in that
  // corner on mobile), but this page's masonry grid can run to hundreds of
  // products, long enough that jumping back to the top is worth the one
  // exception.
  useEffect(() => {
    function handleScroll() {
      setShowScrollTop(window.scrollY > 400);
    }
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Grows visibleCount as the shopper nears the bottom of what's currently
  // rendered — no extra network request, just revealing more of the
  // already-fetched (and already-shuffled) list. Uncapped on purpose: once
  // the shopper reaches the end of the shuffled catalogue, this keeps going
  // and visibleProducts below wraps back around to the start, so the feed
  // never "runs out" — it loops the same products again rather than
  // stopping.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || ordered.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((count) => count + BATCH_SIZE);
        }
      },
      // Starts loading the next batch a bit before the sentinel actually
      // scrolls into view, so new cards are ready by the time the shopper
      // gets there instead of popping in right at the edge of the screen.
      { rootMargin: "800px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [ordered.length]);

  // Wraps around via `i % ordered.length` instead of slicing — past the end
  // of the shuffled list, this just starts handing out the same products
  // again from the top, which is what makes the scroll genuinely infinite.
  // Keyed by id + flat index (not id alone) since the same product can now
  // appear more than once on the page at once.
  const visibleProducts =
    ordered.length === 0
      ? []
      : Array.from({ length: visibleCount }, (_, i) => {
          const product = ordered[i % ordered.length];
          return { product, key: `${product.id}-${i}` };
        });
  const columns = distributeColumns(visibleProducts, columnCount);

  return (
    <div className={styles.page}>
      <Header />

      <main className={styles.main}>
        <h1 className={styles.title}>{dict.store.title}</h1>

        {ordered.length === 0 ? (
          <p className={styles.empty}>{dict.store.noResults}</p>
        ) : (
          <>
            <div className={styles.grid}>
              {columns.map((column, columnIndex) => (
                <div className={styles.column} key={columnIndex}>
                  {column.map(({ product, key }) => (
                    <div className={styles.cardWrap} key={key}>
                      <ProductCard product={product} layout="column" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div ref={sentinelRef} aria-hidden="true" />
          </>
        )}
      </main>

      <Footer />

      <button
        type="button"
        className={`${styles.scrollTopButton} ${showScrollTop ? styles.scrollTopButtonVisible : ""}`}
        onClick={scrollToTop}
        aria-label={dict.scrollTop.label}
        tabIndex={showScrollTop ? 0 : -1}
      >
        <svg viewBox="0 0 20 20" fill="none" className={styles.scrollTopIcon}>
          <path
            d="M10 15V5M5 9l5-5 5 5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <BottomNav active="store" />
    </div>
  );
}
