"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Product } from "@/lib/types";
import { getProductsPage, type GetProductsParams } from "@/lib/api";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import Pagination from "@/components/Pagination/Pagination";
import ProductCard from "@/components/ProductCard/ProductCard";
import { readSessionState, writeSessionState } from "@/lib/sessionState";
import styles from "./CategoryResults.module.css";

interface CategoryResultsProps {
  /** The display name shown as the page heading — the category's name, the
   * brand's name, or (in "search" mode) the raw query string, which is
   * wrapped in the translated "Results for ..." heading instead of shown
   * as-is. */
  resultsTitle: string;
  /** First page, fetched server-side so there's no loading flash on mount. */
  initialProducts: Product[];
  initialLastPage: number;
  initialTotal: number;
  /** From the ?page= search param — kept in sync with it (see goToPage) so
   *  page 2+ has a real, crawlable, shareable URL (docs/seo-a-faire.md §4).
   *  Sort/price filters deliberately stay client-only. */
  initialPage: number;
  /** "search" swaps the empty-state wording and the heading format ("no
   * product matches your search" / "Results for ..." instead of the plain
   * title) — same filter/sort/pagination UI in all three modes. */
  mode?: "category" | "brand" | "search" | "collection";
  /** Required in "category" mode — re-fetches stay scoped to this category. */
  categoryId?: number;
  /** Required in "brand" mode — re-fetches stay scoped to this brand. */
  brandId?: number;
  /** Required in "search" mode — re-fetches stay scoped to this term. */
  searchQuery?: string;
  /** "collection" mode: the collection's fixed query (see lib/collections.ts) —
   *  the shopper's own sort and price filters are applied on top. */
  baseParams?: GetProductsParams;
  /** Under the heading: one line (collections) or a category's
   *  introduction, whose blank-line-separated paragraphs each get a <p>. */
  description?: string;
  /** Rendered under the heading (e.g. the daily-deals countdown). */
  headerExtra?: ReactNode;
  pageSize?: number;
  cardLayout?: "column" | "market";
  /** One continuous list instead of numbered pages: the next page is
   *  fetched and appended as the shopper scrolls near the bottom, like the
   *  /boutique page. No ?page= in the URL in this mode. */
  infinite?: boolean;
  /** Infinite mode only: when set, the loaded products, filters and scroll
   *  position are kept in sessionStorage under this key, so coming back
   *  from a product page lands exactly where the shopper left off. */
  restoreKey?: string;
}

const PAGE_SIZE = 9;

// Below this the page has no numbered pagination: the list just keeps
// loading as the shopper scrolls (same breakpoint as the desktop layout in
// CategoryResults.module.css).
const MOBILE_QUERY = "(max-width: 1023px)";

function subscribeMobile(onChange: () => void) {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false
  );
}

// Same idle expiry as StorePage's shuffle session.
const RESTORE_TTL_MS = 30 * 60 * 1000;

interface RestoredList {
  products: Product[];
  page: number;
  lastPage: number;
  total: number;
  sort: SortOption;
  appliedRange: { min: number | null; max: number | null };
  minPrice: string;
  maxPrice: string;
  scrollY: number;
}

type SortOption = "" | "price-asc" | "price-desc" | "name-asc";

const SORT_TO_PARAMS: Record<Exclude<SortOption, "">, Pick<GetProductsParams, "sort_by" | "sort_dir">> = {
  "price-asc": { sort_by: "base_price", sort_dir: "asc" },
  "price-desc": { sort_by: "base_price", sort_dir: "desc" },
  "name-asc": { sort_by: "name", sort_dir: "asc" },
};

export default function CategoryResults({
  resultsTitle,
  initialProducts,
  initialLastPage,
  initialTotal,
  initialPage,
  mode = "category",
  categoryId,
  brandId,
  searchQuery,
  baseParams,
  description,
  headerExtra,
  pageSize = PAGE_SIZE,
  cardLayout = "market",
  infinite: alwaysInfinite = false,
  restoreKey,
}: CategoryResultsProps) {
  // Phones and tablets always get the continuous list; numbered pages are
  // a desktop-only thing.
  const isMobile = useIsMobile();
  const infinite = alwaysInfinite || isMobile;
  const dict = useDictionary();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isEmptySearch = mode === "search" && (searchQuery ?? "").trim() === "";
  const noResultsMessage = isEmptySearch
    ? dict.search.emptyPrompt
    : mode === "search"
      ? dict.search.noResults
      : dict.category.noResults;
  const heading =
    mode === "search" ? (isEmptySearch ? dict.header.search : dict.search.resultsFor(resultsTitle)) : resultsTitle;
  const SORT_LABELS: Record<Exclude<SortOption, "">, string> = {
    "price-asc": dict.category.sortPriceAsc,
    "price-desc": dict.category.sortPriceDesc,
    "name-asc": dict.category.sortNameAsc,
  };
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [appliedRange, setAppliedRange] = useState<{ min: number | null; max: number | null }>({
    min: null,
    max: null,
  });
  const [sort, setSort] = useState<SortOption>("");
  const [page, setPageState] = useState(initialPage);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [products, setProducts] = useState(initialProducts);
  const [lastPage, setLastPage] = useState(initialLastPage);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const isFirstRender = useRef(true);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // Infinite mode: only the latest request may update the list (a sort
  // change while a "load more" is in flight must win over it).
  const requestIdRef = useRef(0);
  // Scroll position to jump back to once restored products are rendered;
  // while pending, nothing may overwrite the saved session.
  const pendingScrollRef = useRef<number | null>(null);
  const storageKey = infinite && restoreKey ? `gooz:list:${restoreKey}` : null;

  function buildParams(
    n: number,
    sortOption: SortOption,
    range: { min: number | null; max: number | null }
  ): GetProductsParams {
    return {
      page: n,
      per_page: pageSize,
      category_id: mode === "category" ? categoryId : undefined,
      brand_id: mode === "brand" ? brandId : undefined,
      q: mode === "search" ? searchQuery : undefined,
      min_price: range.min ?? undefined,
      max_price: range.max ?? undefined,
      ...(mode === "collection" ? baseParams : {}),
      ...(sortOption ? SORT_TO_PARAMS[sortOption] : {}),
    };
  }

  // Infinite mode's only way of fetching: page 1 replaces the list (new
  // sort/filter), any later page is appended to it.
  function loadInfinite(n: number, sortOption: SortOption, range: { min: number | null; max: number | null }) {
    const requestId = ++requestIdRef.current;
    if (n === 1) setLoading(true);
    else setLoadingMore(true);

    getProductsPage(buildParams(n, sortOption, range))
      .then((result) => {
        if (requestId !== requestIdRef.current) return;
        setProducts((previous) => {
          if (n === 1) return result.products;
          const seen = new Set(previous.map((product) => product.id));
          return [...previous, ...result.products.filter((product) => !seen.has(product.id))];
        });
        setPageState(n);
        setLastPage(result.lastPage);
        setTotal(result.total);
      })
      .catch(() => {
        if (requestId === requestIdRef.current && n === 1) setProducts([]);
      })
      .finally(() => {
        if (requestId !== requestIdRef.current) return;
        setLoading(false);
        setLoadingMore(false);
      });
  }

  // Back from a product page: put the list back exactly as it was.
  useEffect(() => {
    if (!storageKey) return;
    const saved = readSessionState<RestoredList>(storageKey, RESTORE_TTL_MS);
    if (!saved || saved.products.length === 0) return;
    setProducts(saved.products);
    setPageState(saved.page);
    setLastPage(saved.lastPage);
    setTotal(saved.total);
    setSort(saved.sort);
    setAppliedRange(saved.appliedRange);
    setMinPrice(saved.minPrice);
    setMaxPrice(saved.maxPrice);
    pendingScrollRef.current = saved.scrollY;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const target = pendingScrollRef.current;
    if (target === null) return;
    const frame = requestAnimationFrame(() => window.scrollTo(0, target));
    const timer = window.setTimeout(() => {
      window.scrollTo(0, target);
      pendingScrollRef.current = null;
    }, 300);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [products]);

  // Keeps the saved session current (throttled on scroll), so it's already
  // up to date when the shopper taps a product and this page unmounts.
  useEffect(() => {
    if (!storageKey) return;
    const key = storageKey;
    let timer: number | undefined;
    function save() {
      timer = undefined;
      if (pendingScrollRef.current !== null) return;
      writeSessionState<RestoredList>(key, {
        products,
        page,
        lastPage,
        total,
        sort,
        appliedRange,
        minPrice,
        maxPrice,
        scrollY: window.scrollY,
      });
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
    // minPrice/maxPrice are left out on purpose: typing in the price inputs
    // shouldn't rewrite the session on every keystroke — they're saved with
    // the next scroll or list change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, products, page, lastPage, total, sort, appliedRange]);

  // Infinite mode: fetch the next page a bit before the shopper reaches the
  // end of the list. Re-armed after every load, so a short list on a tall
  // screen keeps loading until the screen is full or the list is complete.
  useEffect(() => {
    if (!infinite) return;
    const sentinel = sentinelRef.current;
    if (!sentinel || page >= lastPage || loading || loadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadInfinite(page + 1, sort, appliedRange);
      },
      { rootMargin: "800px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infinite, page, lastPage, loading, loadingMore, sort, appliedRange]);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    // Infinite mode fetches through loadInfinite instead.
    if (infinite) return;

    if (isEmptySearch) {
      setProducts([]);
      setLastPage(1);
      setTotal(0);
      return;
    }

    let cancelled = false;
    setLoading(true);

    getProductsPage(buildParams(page, sort, appliedRange))
      .then((result) => {
        if (cancelled) return;
        setProducts(result.products);
        setLastPage(result.lastPage);
        setTotal(result.total);
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, sort, appliedRange, categoryId, brandId, searchQuery, mode]);

  // Keeps ?page= in the address bar in sync with the current page — a
  // crawler (or a shared link) landing on this URL with ?page=2 gets that
  // page for real (see CategoryPage/SearchPage's own getProductsPage call),
  // and browser back/forward works. scroll:false so paging doesn't jump the
  // viewport back to the top of the document.
  function pageHref(n: number): string {
    const params = new URLSearchParams(searchParams.toString());
    if (n > 1) params.set("page", String(n));
    else params.delete("page");
    const query = params.toString();
    return `${pathname}${query ? `?${query}` : ""}`;
  }

  function goToPage(n: number) {
    setPageState(n);
    router.push(pageHref(n), { scroll: false });
  }

  function applyPriceFilter() {
    const range = {
      min: minPrice.trim() ? Number(minPrice) : null,
      max: maxPrice.trim() ? Number(maxPrice) : null,
    };
    setAppliedRange(range);
    if (infinite) loadInfinite(1, sort, range);
    else goToPage(1);
  }

  function changeSort(value: SortOption) {
    setSort(value);
    if (infinite) loadInfinite(1, value, appliedRange);
    else goToPage(1);
  }

  return (
    <section className={styles.section} id="catalogue">
      <h1 className={styles.pageTitle}>{heading}</h1>
      {(description || headerExtra) && (
        <div className={styles.intro}>
          {description && (
            <div className={styles.descriptionText}>
              {description
                .split(/\n\s*\n/)
                .map((paragraph) => paragraph.trim())
                .filter(Boolean)
                .map((paragraph, index) => (
                  <p key={index} className={styles.description}>
                    {paragraph}
                  </p>
                ))}
            </div>
          )}
          {headerExtra}
        </div>
      )}

      <div className={styles.resultBar}>
        <p className={styles.count}>{dict.category.resultsFound(total)}</p>

        <div className={styles.resultActions}>
          <div className={styles.sortPill}>
            <select
              className={styles.sortSelect}
              aria-label={dict.category.sortBy}
              value={sort}
              onChange={(e) => changeSort(e.target.value as SortOption)}
            >
              <option value="">{dict.category.sortDefault}</option>
              {Object.entries(SORT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <img src="/icon/product-detail/chevron-down.svg" alt="" className={styles.sortChevron} />
          </div>

          <button
            type="button"
            className={styles.filterToggle}
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <FilterIcon className={styles.filterIcon} />
            {dict.category.filters}
          </button>
        </div>
      </div>

      <div className={styles.layout}>
        <aside className={`${styles.filters} ${filtersOpen ? styles.filtersOpen : ""}`}>
          <p className={styles.filterTitle}>{dict.category.filters}</p>

          <div className={styles.priceRow}>
            <label className={styles.priceField}>
              <span>{dict.category.priceMin}</span>
              <input
                type="number"
                min={0}
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                className={styles.priceInput}
              />
            </label>
            <label className={styles.priceField}>
              <span>{dict.category.priceMax}</span>
              <input
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                className={styles.priceInput}
              />
            </label>
          </div>

          <button type="button" className={styles.filterButton} onClick={applyPriceFilter}>
            {dict.category.applyFilter}
          </button>
        </aside>

        {products.length > 0 ? (
          <div className={cardLayout === "market" ? styles.marketGrid : styles.grid} aria-busy={loading}>
            {products.map((product) => (
              <ProductCard key={product.id} product={product} layout={cardLayout} />
            ))}
          </div>
        ) : (
          <p className={styles.emptyState}>{noResultsMessage}</p>
        )}
      </div>

      {infinite && (
        <>
          <div ref={sentinelRef} aria-hidden="true" />
          {loadingMore && (
            <p className={styles.loadingMore} role="status">
              {dict.category.loadingMore}
            </p>
          )}
        </>
      )}
      {/* Also hidden by CSS below the desktop breakpoint, so the server
          render (which can't know the screen size) never flashes it on a
          phone before the continuous list takes over. */}
      {!alwaysInfinite && !isMobile && (
        <div className={styles.paginationDesktop}>
          <Pagination page={page} lastPage={lastPage} loading={loading} pageHref={pageHref} onNavigate={goToPage} />
        </div>
      )}
    </section>
  );
}

function FilterIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none">
      <path
        d="M3 5h14M6 10h8M8.5 15h3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
