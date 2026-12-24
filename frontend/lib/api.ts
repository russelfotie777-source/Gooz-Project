import type {
  Address,
  Announcement,
  ApiPaymentMethod,
  Article,
  ArticleSummary,
  ArticleType,
  AppNotification,
  AppPromoSetting,
  AuthResponse,
  Banner,
  Brand,
  BrandWithIntro,
  Cart,
  CartItemLine,
  Category,
  CategoryWithIntro,
  City,
  DeliveryEstimate,
  Favorite,
  HomepageAdSetting,
  HomepageSection,
  Neighborhood,
  Order,
  OrderItemLine,
  PaymentOptions,
  PendingPaymentInfo,
  Product,
  ProductImage,
  ProductReviews,
  ProductVariant,
  Review,
  ReviewSummary,
  Ticket,
  TicketPriority,
  User,
  Warehouse,
} from "./types";
import { unstable_rethrow } from "next/navigation";
import type { Locale } from "./i18n/config";
import { notifySessionExpired } from "./sessionEvents";

// Talks to the Laravel API described in API.md. A "use client" component's
// fetch runs in the shopper's own browser and genuinely needs
// NEXT_PUBLIC_API_URL to be reachable from there (e.g. a devtunnels forward
// while testing on a phone). A Server Component's fetch runs in this same
// Node process as the backend, so it should always go straight to the real
// backend (fast, reliable, no network hop) rather than out through whatever
// public-facing tunnel NEXT_PUBLIC_API_URL happens to point at during that
// kind of testing — INTERNAL_API_URL (server-only, never sent to the
// browser) exists for exactly that split; it only needs setting when the
// backend isn't reachable at 127.0.0.1:8001 from this machine.
const PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8001/api/v1";
const API_BASE_URL =
  typeof window === "undefined" ? (process.env.INTERNAL_API_URL ?? "http://127.0.0.1:8001/api/v1") : PUBLIC_API_URL;

// File uploads (banner images, ...) come back as a path relative to the
// Laravel app's own origin (e.g. "/storage/banners/x.jpg"), not the "/api/v1"
// API root. These URLs end up in HTML the browser loads directly (<img
// src>), so — unlike API_BASE_URL above — this always resolves against the
// public-facing origin, even when computed during SSR.
const API_ORIGIN = PUBLIC_API_URL.replace(/\/api\/v1\/?$/, "");

export function resolveMediaUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${API_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

// Large decorative site assets (hero/home/promo images) live on the same R2
// bucket as user-uploaded media, under a "static/" prefix, instead of being
// bundled into the app under public/images/ — keeps the repo and build
// small. NEXT_PUBLIC_MEDIA_URL is already a required env var for this
// project (see .env.example — the backend defaults to MEDIA_DISK=s3).
export function staticAssetUrl(path: string): string {
  const relative = path.startsWith("/") ? path.slice(1) : path;
  return `${process.env.NEXT_PUBLIC_MEDIA_URL}/static/${relative}`;
}

interface ApiCollection<T> {
  data: T[];
}

interface ApiPageMeta {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
}

interface PaginatedApiCollection<T> extends ApiCollection<T> {
  meta: ApiPageMeta;
}

interface ApiResource<T> {
  data: T;
}

// Laravel's 422 validation shape (API.md §1): {"message": "...", "errors": {"field": ["..."]}}.
// Business-rule errors (wrong credentials, suspended account) come through
// the same shape as a single-field `errors` entry, already in French.
//
// `status` is what lets a caller tell "the server said no" (401: really not
// authenticated) apart from "we couldn't reach the server at all" (network
// failure — status undefined) or "the server broke" (5xx) — see
// isUnauthorized()/isNetworkFailure() below. Before this field existed,
// every failure mode collapsed into the same catch block, so a offline
// blip during checkout looked identical to a revoked session.
export class ApiValidationError extends Error {
  errors: Record<string, string[]>;

  status?: number;

  constructor(message: string, errors: Record<string, string[]> = {}, status?: number) {
    super(message);
    this.name = "ApiValidationError";
    this.errors = errors;
    this.status = status;
  }
}

/**
 * HTTP 409 "pending_payment_in_progress": a payment request the shopper can
 * still validate (a prompt on their phone, a payment page they started)
 * stands in the way. Never a plain error to toast — the shopper is asked
 * whether to keep it or abandon it (PendingPaymentDialog), then the request
 * is sent again with replace_pending.
 */
export class PendingPaymentConflictError extends ApiValidationError {
  pending: PendingPaymentInfo;

  constructor(message: string, pending: PendingPaymentInfo) {
    super(message, {}, 409);
    this.name = "PendingPaymentConflictError";
    this.pending = pending;
  }
}

/**
 * HTTP 422 with out_of_zone: the delivery point is further from every
 * active warehouse than the admin-set maximum (max_delivery_km). Not a
 * failure to retry: the shopper is told the zone isn't served yet and
 * offered pickup or WhatsApp instead.
 */
export class OutOfDeliveryZoneError extends ApiValidationError {
  distanceKm: number;

  maxDeliveryKm: number;

  constructor(message: string, distanceKm: number, maxDeliveryKm: number) {
    super(message, {}, 422);
    this.name = "OutOfDeliveryZoneError";
    this.distanceKm = distanceKm;
    this.maxDeliveryKm = maxDeliveryKm;
  }
}

function outOfZoneFrom(
  body: { out_of_zone?: boolean; message?: string; distance_km?: number; max_delivery_km?: number } | null
): OutOfDeliveryZoneError | null {
  return body?.out_of_zone
    ? new OutOfDeliveryZoneError(body.message ?? "", Number(body.distance_km), Number(body.max_delivery_km))
    : null;
}

/** True only for a real 401 response — the one case where "please log in again" is the correct UI. */
export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiValidationError && error.status === 401;
}

/** True when the request never got a response at all (offline, DNS failure, backend down mid-request). */
export function isNetworkFailure(error: unknown): boolean {
  return error instanceof ApiValidationError && error.status === undefined;
}

// Public/shared data (catalogue, categories, banners...) doesn't need a
// fresh fetch on every single request the way cart/order/profile data does
// — taggedCache() lets Next serve a recent cached response instead
// (performance audit: this was previously hardcoded to `no-store`
// everywhere, meaning even the homepage re-fetched from Laravel on every
// visit for data that's identical for every visitor).
//
// Each call site tags its fetch with the resource(s) it reads — this is what
// lets app/api/revalidate/route.ts clear just that resource's cached
// fetches on demand (revalidateTag), instead of waiting up to 60s for the
// next natural revalidation and hoping it actually fires. That matters
// because self-hosted ISR (no CDN in front, just `next start` behind Nginx)
// doesn't reliably background-revalidate on its own once a page's initial
// build-time render is stale enough — confirmed live when a deactivated
// product kept showing on the homepage well past its 60s window. The admin
// panel calls that route whenever it changes something customers see (see
// Laravel's RevalidateFrontendCache job), so the fix is now immediate
// instead of needing a manual rebuild.
function taggedCache(...tags: string[]): RequestInit {
  return { next: { revalidate: 60, tags } };
}

async function apiFetch<T>(path: string, init: RequestInit = { cache: "no-store" }): Promise<T> {
  const res = await fetchOrThrow(`${API_BASE_URL}${path}`, init);
  if (!res.ok) {
    if (res.status === 422) {
      const outOfZone = outOfZoneFrom(await res.json().catch(() => null));
      if (outOfZone) throw outOfZone;
    }
    throw new ApiValidationError(`API ${path} -> ${res.status}`, {}, res.status);
  }
  return res.json();
}

// Wraps fetch() itself so a network-level failure (offline, DNS, connection
// refused — fetch() rejecting before any response exists) surfaces as the
// same ApiValidationError type as an HTTP error response, just with
// `status` left undefined instead of set. Every caller in this file goes
// through this instead of a bare `fetch()` so isNetworkFailure() works
// everywhere, not just on the endpoints someone remembered to wrap.
async function fetchOrThrow(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    // Next throws its own internal errors through this same catch (e.g. the
    // "cache: no-store during static generation" signal that tells it to
    // fall back to dynamic rendering for this route) — those must propagate
    // unchanged or Next can't recognize them and hard-fails the build
    // instead of just rendering the route dynamically. Only a genuine
    // network failure reaches the line below.
    unstable_rethrow(error);
    const message = error instanceof Error ? error.message : "Network request failed";
    throw new ApiValidationError(message, {}, undefined);
  }
}

async function postAuth<T = AuthResponse>(path: string, payload: object): Promise<T> {
  const res = await fetchOrThrow(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiValidationError(body?.message ?? `API ${path} -> ${res.status}`, body?.errors ?? {}, res.status);
  }

  return res.json();
}

export async function login(phone: string, password: string, deviceName?: string): Promise<AuthResponse> {
  return postAuth("/login", { phone, password, device_name: deviceName });
}

export async function register(
  name: string,
  phone: string,
  password: string,
  passwordConfirmation: string,
  recoveryEmail?: string
): Promise<AuthResponse> {
  return postAuth("/register", {
    name,
    phone,
    password,
    password_confirmation: passwordConfirmation,
    recovery_email: recoveryEmail || undefined,
  });
}

// "mot de passe oublié" for phone+password accounts (see
// ForgotPasswordPhoneModal) — distinct from ForgotPasswordModal's Firebase
// sendPasswordResetEmail, which only applies to email-mode accounts.
// Deliberately generic response either way (see AuthController::
// forgotPassword) — never throws on an unknown phone or a missing recovery
// email, so the caller always shows the same "check your email" message.
export async function requestPasswordReset(phone: string): Promise<{ message: string }> {
  return postAuth<{ message: string }>("/forgot-password", { phone });
}

export async function confirmPasswordReset(
  phone: string,
  token: string,
  password: string,
  passwordConfirmation: string
): Promise<{ message: string }> {
  return postAuth<{ message: string }>("/reset-password", {
    phone,
    token,
    password,
    password_confirmation: passwordConfirmation,
  });
}

// Backend verifies the Firebase ID token itself (App\Services\
// FirebaseIdTokenVerifier) — this call never carries a provider secret, only
// the token Firebase's own popup flow already produced client-side.
export async function socialLogin(idToken: string, deviceName?: string): Promise<AuthResponse> {
  return postAuth("/auth/social", { id_token: idToken, device_name: deviceName });
}

// Best-effort: revokes the token server-side. Called on logout alongside
// clearing the local session — if it fails (offline, expired token), the
// local session is cleared anyway, so it's not worth surfacing an error for.
export async function logout(token: string): Promise<void> {
  await fetch(`${API_BASE_URL}/logout`, {
    method: "POST",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

// Called on Profile mount to confirm the stored token is still valid and to
// refresh the user's data (API.md: "pratique pour vérifier au démarrage de
// l'app si le token stocké est encore valide"). Throws on 401 (revoked,
// expired, or the account was suspended) so the caller can clear the stale
// local session.
export async function getMe(token: string): Promise<User> {
  const { data } = await authedFetch<ApiResource<User>>("/me", token);
  return data;
}

export type ProfilePayload = {
  name: string;
  phone: string;
  recovery_email?: string | null;
};

export async function updateProfile(token: string, payload: ProfilePayload): Promise<User> {
  const { data } = await authedFetch<ApiResource<User>>("/me", token, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  return data;
}

export async function uploadAvatar(token: string, file: File): Promise<User> {
  const formData = new FormData();
  formData.append("avatar", file);
  const { data } = await authedFetch<ApiResource<User>>("/me/avatar", token, {
    method: "POST",
    body: formData,
  });
  return data;
}

export async function removeAvatar(token: string): Promise<User> {
  const { data } = await authedFetch<ApiResource<User>>("/me/avatar", token, { method: "DELETE" });
  return data;
}

// Irreversible: anonymizes the account server-side and revokes every token
// (see AuthController::destroy) — requires the current password as a final
// identity check, so a stolen/left-open session alone can't trigger it.
// Goes through authedFetch like every other authenticated call so a real
// 401 here is recognized by isUnauthorized() (and triggers the same global
// session-expired handling) instead of being indistinguishable from a wrong
// password or a network failure — the raw fetch() this used to use built its
// ApiValidationError without a status at all.
export async function deleteAccount(token: string, password: string): Promise<void> {
  await authedFetch<void>("/me", token, {
    method: "DELETE",
    body: JSON.stringify({ password }),
  });
}

// Laravel returns `decimal` columns as strings (e.g. "20000.00") to avoid
// float precision loss — coerce them here so the rest of the app can treat
// Product/ProductVariant prices as the `number` the types declare.
function normalizeImage(raw: ProductImage): ProductImage {
  return raw;
}

function normalizeVariant(raw: ProductVariant): ProductVariant {
  return {
    ...raw,
    base_price: Number(raw.base_price),
    promo_price: raw.promo_price != null ? Number(raw.promo_price) : null,
    price: Number(raw.price),
    // Absent from the card lists (?fields=card), see toCard().
    cost_price: raw.cost_price != null ? Number(raw.cost_price) : null,
    tax_rate: raw.tax_rate != null ? Number(raw.tax_rate) : null,
    images: (raw.images ?? []).map(normalizeImage),
  };
}

function normalizeProduct(raw: Product): Product {
  return {
    ...raw,
    price_from: raw.price_from !== null && raw.price_from !== undefined ? Number(raw.price_from) : null,
    images: raw.images ?? [],
    variants: (raw.variants ?? []).map(normalizeVariant),
    specifications: raw.specifications ?? [],
  };
}

/** Cards show two lines of description at most (ProductCard's .description). */
const CARD_EXCERPT_LENGTH = 160;

export function cardExcerpt(text: string | null | undefined): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat === "") return null;
  return flat.length > CARD_EXCERPT_LENGTH ? `${flat.slice(0, CARD_EXCERPT_LENGTH - 1).trimEnd()}…` : flat;
}

// A product as a catalogue card needs it. Product lists are rendered into
// every page's HTML (twice: the markup, and the data React hydrates from),
// so the product page's long texts — full description, specifications,
// details, more info and their English versions, often several KB per
// product — weighed down the homepage, the shop and every category page for
// nothing a card shows. The backend already sends lists this way
// (?fields=card, ProductCardResource); doing it here too keeps pages light
// whatever API version answers, and drops the variants' internal figures.
export function toCard(product: Product): Product {
  return {
    ...product,
    description: cardExcerpt(product.description),
    description_en: cardExcerpt(product.description_en),
    meta_description: null,
    meta_description_en: null,
    specifications: [],
    specifications_en: [],
    product_details: null,
    product_details_en: null,
    more_info: null,
    more_info_en: null,
    brand: product.brand
      ? ({ id: product.brand.id, name: product.brand.name, slug: product.brand.slug, logo: product.brand.logo } as Brand)
      : undefined,
    categories: product.categories?.map(
      (category) =>
        ({ id: category.id, name: category.name, name_en: category.name_en, slug: category.slug }) as Category
    ),
    // A card shows the thumbnail (400px) when there is one: one URL per
    // photo instead of two.
    images: product.images.map((image) => ({
      ...image,
      image_url: image.thumbnail_url ?? image.image_url,
      thumbnail_url: null,
    })),
    variants: product.variants.map((variant) => ({ ...variant, cost_price: null, tax_rate: null, images: [] })),
  };
}

const normalizeCard = (raw: Product) => toCard(normalizeProduct(raw));

export interface GetProductsParams {
  category_id?: number | number[];
  brand_id?: number | number[];
  q?: string;
  is_promotion?: boolean;
  min_price?: number;
  max_price?: number;
  /** No dedicated "distinct colors" endpoint exists — see CatalogueSection's colors facet. */
  color?: string | string[];
  /** best_sellers ranks by total quantity ordered (ProductController::index). */
  sort_by?: "created_at" | "base_price" | "name" | "best_sellers" | "most_viewed" | "discount";
  sort_dir?: "asc" | "desc";
  per_page?: number;
  page?: number;
  /** Adds stock_quantity to each product and variant (off by default) — see ProductController::index. */
  with_stock?: boolean;
  /** Just these products (backend caps it at 100) — see getProductsByIds(). */
  ids?: number[];
}

/** "card" (default for lists): catalogue cards. "full": the whole product, as the product page has it. */
type ProductFields = { fields?: "card" | "full" };

function buildQuery(params: GetProductsParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) search.append(`${key}[]`, String(item));
    } else {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

// Sample size for the homepage's curated carousels (on sale / popular /
// recommended) — these aren't paginated UI, just "first N of a broad pool",
// so they don't need CatalogueSection's real pagination. Was 200 (used for
// the paginated catalogue too, downloading everything then slicing/
// filtering in the browser) — see CatalogueSection/CategoryResults/
// SearchPage, which now call getProductsPage() with a real per_page instead.
export const PRODUCT_FETCH_CAP = 40;

// Lists come as catalogue cards unless `fields: "full"` is asked for (the
// sitemap and the Merchant Center feed need the whole products).
function listQuery({ fields = "card", ...params }: GetProductsParams & ProductFields): string {
  return buildQuery(fields === "card" ? { ...params, fields: "card" } as GetProductsParams : params);
}

function listNormalizer(fields: ProductFields["fields"] = "card"): (raw: Product) => Product {
  return fields === "card" ? normalizeCard : normalizeProduct;
}

export async function getProducts(params: GetProductsParams & ProductFields = {}): Promise<Product[]> {
  const { data } = await apiFetch<ApiCollection<Product>>(`/products${listQuery(params)}`, taggedCache("products"));
  return data.map(listNormalizer(params.fields));
}

// Several given products in one request (as cards), in the order asked —
// "recently viewed" and "for you" used to fetch them one request each.
// Products that are hidden or gone are simply left out. An API too old to
// know ?ids[] answers with an unrelated page instead: whatever it left out
// is then fetched one by one, as before.
export async function getProductsByIds(ids: number[]): Promise<Product[]> {
  const wanted = Array.from(new Set(ids)).slice(0, 100);
  if (wanted.length === 0) return [];

  const found = new Map(
    (await getProducts({ ids: wanted, per_page: wanted.length })).map((product) => [product.id, product])
  );
  const missing = wanted.filter((id) => !found.has(id));
  if (missing.length > 0) {
    const fetched = await Promise.allSettled(missing.map((id) => getProduct(id)));
    for (const result of fetched) {
      if (result.status === "fulfilled") found.set(result.value.id, toCard(result.value));
    }
  }

  return wanted.flatMap((id) => {
    const product = found.get(id);
    return product ? [product] : [];
  });
}

export interface ProductsPage {
  products: Product[];
  currentPage: number;
  lastPage: number;
  total: number;
}

// Real server-side pagination — unlike getProducts(), keeps the pagination
// envelope instead of discarding it, for callers with actual page/filter/
// sort controls (CatalogueSection, CategoryResults, SearchPage).
export async function getProductsPage(params: GetProductsParams & ProductFields = {}): Promise<ProductsPage> {
  const { data, meta } = await apiFetch<PaginatedApiCollection<Product>>(
    `/products${listQuery(params)}`,
    taggedCache("products")
  );
  return {
    products: data.map(listNormalizer(params.fields)),
    currentPage: meta.current_page,
    lastPage: meta.last_page,
    total: meta.total,
  };
}

// Every product matching `params`, all pages — the backend caps per_page at
// 200 (ProductController::index), so one request would silently truncate
// once the catalogue grows past that. For the sitemap and the Merchant
// Center feed, which need the whole catalogue.
export async function getAllProducts(params: Omit<GetProductsParams, "page" | "per_page"> = {}): Promise<Product[]> {
  const first = await getProductsPage({ ...params, per_page: 200, page: 1, fields: "full" });
  const products = [...first.products];

  for (let page = 2; page <= first.lastPage; page++) {
    const next = await getProductsPage({ ...params, per_page: 200, page, fields: "full" });
    products.push(...next.products);
  }

  return products;
}

// ---------------------------------------------------------------------------
// Blog (/blog) — published articles only, see backend ArticleController.

export interface ArticlesPage {
  articles: ArticleSummary[];
  currentPage: number;
  lastPage: number;
  total: number;
}

export async function getArticlesPage(
  params: { page?: number; per_page?: number; type?: ArticleType } = {}
): Promise<ArticlesPage> {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(params.page));
  if (params.per_page) query.set("per_page", String(params.per_page));
  if (params.type) query.set("type", params.type);
  const qs = query.toString();
  const { data, meta } = await apiFetch<PaginatedApiCollection<ArticleSummary>>(
    `/articles${qs ? `?${qs}` : ""}`,
    taggedCache("articles")
  );
  return { articles: data, currentPage: meta.current_page, lastPage: meta.last_page, total: meta.total };
}

/** Every published article (sitemap). */
export async function getAllArticles(): Promise<ArticleSummary[]> {
  const first = await getArticlesPage({ per_page: 100, page: 1 });
  const articles = [...first.articles];
  for (let page = 2; page <= first.lastPage; page++) {
    articles.push(...(await getArticlesPage({ per_page: 100, page })).articles);
  }
  return articles;
}

/** null = no published article with this slug (draft, deleted, typo). */
export async function getArticle(slug: string): Promise<Article | null> {
  try {
    const { data } = await apiFetch<ApiResource<Article>>(
      `/articles/${encodeURIComponent(slug)}`,
      taggedCache("articles", "products")
    );
    // Shown as catalogue cards (ArticleProducts).
    return { ...data, products: data.products.map(normalizeCard) };
  } catch (error) {
    if (error instanceof ApiValidationError && error.status === 404) return null;
    throw error;
  }
}

export async function getProduct(id: number): Promise<Product> {
  const { data } = await apiFetch<ApiResource<Product>>(`/products/${id}`, taggedCache("products"));
  return normalizeProduct(data);
}

// "Souvent acheté aussi" on the product page — see ProductController::
// related(): co-purchased products first (ranked by frequency), filled out
// with same-category ones when there isn't enough order history yet.
export async function getRelatedProducts(productId: number): Promise<Product[]> {
  const { data } = await apiFetch<ApiCollection<Product>>(
    `/products/${productId}/related?fields=card`,
    taggedCache("products")
  );
  return data.map(normalizeCard);
}

// "Les clients ont aussi consulté" — same idea as getRelatedProducts, off
// anonymous view sessions instead of orders. See ProductController::
// alsoViewed() / trackProductView() below.
export async function getAlsoViewedProducts(productId: number): Promise<Product[]> {
  const { data } = await apiFetch<ApiCollection<Product>>(
    `/products/${productId}/also-viewed?fields=card`,
    taggedCache("products")
  );
  return data.map(normalizeCard);
}

// Fire-and-forget: records that this browsing session viewed this product,
// feeding getAlsoViewedProducts() for everyone else. Never meant to block
// or fail the page — see ProductDetail's effect that calls this, which
// swallows any error.
export async function trackProductView(productId: number, sessionToken: string): Promise<void> {
  await fetch(`${API_BASE_URL}/products/${productId}/view`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_token: sessionToken }),
  });
}

async function getCategoriesWithIntro(): Promise<CategoryWithIntro[]> {
  const { data } = await apiFetch<ApiCollection<CategoryWithIntro>>("/categories", taggedCache("categories"));
  return data;
}

// Without the introduction texts: this list goes to client components on
// every page (Header's category menus, HeroSection), so ~40 paragraphs in two
// languages would be serialized into every page's HTML for nothing. Only the
// category page shows one: getCategoryIntro(), same cached fetch.
export async function getCategories(): Promise<Category[]> {
  return (await getCategoriesWithIntro()).map(({ description, description_en, ...category }) => {
    void description;
    void description_en;
    return category;
  });
}

/** The category page's introduction in this language, or null — never the
 *  other language's text as a stand-in. */
export async function getCategoryIntro(slug: string, lang: Locale): Promise<string | null> {
  const category = (await getCategoriesWithIntro()).find((item) => item.slug === slug);
  const text = lang === "en" ? category?.description_en : category?.description;
  return text?.trim() || null;
}

async function getBrandsWithIntro(): Promise<BrandWithIntro[]> {
  const { data } = await apiFetch<ApiCollection<BrandWithIntro>>("/brands", taggedCache("brands"));
  return data;
}

// Without the introduction texts, same reason as getCategories(): the list
// goes to client components (homepage brand rows, /marques). Only the brand
// page shows one: getBrandIntro(), same cached fetch.
export async function getBrands(): Promise<Brand[]> {
  return (await getBrandsWithIntro()).map(({ description, description_en, ...brand }) => {
    void description;
    void description_en;
    return brand;
  });
}

/** The brand page's introduction in this language, or null — never the
 *  other language's text as a stand-in. */
export async function getBrandIntro(slug: string, lang: Locale): Promise<string | null> {
  const brand = (await getBrandsWithIntro()).find((item) => item.slug === slug);
  const text = lang === "en" ? brand?.description_en : brand?.description;
  return text?.trim() || null;
}

export async function getBanners(location?: Banner["location"]): Promise<Banner[]> {
  const query = location ? `?location=${location}` : "";
  const { data } = await apiFetch<ApiCollection<Banner>>(`/banners${query}`, taggedCache("banners"));
  return data;
}

export async function getAnnouncements(): Promise<Announcement[]> {
  const { data } = await apiFetch<ApiCollection<Announcement>>("/announcements", taggedCache("announcements"));
  return data;
}

export async function getAppPromo(): Promise<AppPromoSetting> {
  const { data } = await apiFetch<ApiResource<AppPromoSetting>>("/app-promo", taggedCache("app-promo"));
  return data;
}

export const NO_REVIEWS: ProductReviews = { items: [], summary: { average: null, count: 0 } };

// Public — only ever returns admin-approved reviews (see ReviewController::index),
// plus the average/count over all of them (not just this first page).
export async function getProductReviews(productId: number): Promise<ProductReviews> {
  const { data, summary } = await apiFetch<PaginatedApiCollection<Review> & { summary?: ReviewSummary }>(
    `/products/${productId}/reviews`,
    taggedCache("reviews")
  );
  return { items: data, summary: summary ?? { average: null, count: data.length } };
}

// Admin-picked products for FlashSacrificeCard/MysteryBoxCard (see
// Admin\HomepageAdSettingController) — either can come back null, meaning
// no pick yet (HomePage.tsx falls back to an automatic choice for the
// flash-sacrifice slot; the mystery box just stays generic).
export async function getHomepageAdSettings(): Promise<HomepageAdSetting> {
  const { data } = await apiFetch<ApiResource<HomepageAdSetting>>("/homepage-ads", taggedCache("products", "homepage-ads"));
  return {
    // Both shown as cards on the homepage.
    flash_sacrifice_product: data.flash_sacrifice_product ? normalizeCard(data.flash_sacrifice_product) : null,
    mystery_box_product: data.mystery_box_product ? normalizeCard(data.mystery_box_product) : null,
  };
}

// Admin-configured homepage sections (Admin\HomepageSectionController) —
// resolved server-side (manual picks or an automatic strategy) into
// products/categories/brands, see HomepageSectionController::present().
export async function getHomepageSections(): Promise<HomepageSection[]> {
  const { data } = await apiFetch<ApiCollection<HomepageSection>>(
    "/homepage-sections",
    taggedCache("products", "categories", "brands", "homepage-sections")
  );
  return data.map((section) =>
    // Rows of catalogue cards (DynamicHomepageSection).
    section.content_type === "products" ? { ...section, products: section.products.map(normalizeCard) } : section
  );
}

export async function subscribeNewsletter(email: string): Promise<void> {
  const res = await fetchOrThrow(`${API_BASE_URL}/newsletter/subscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiValidationError(body?.message ?? `API /newsletter/subscribe -> ${res.status}`, body?.errors ?? {}, res.status);
  }
}

function normalizeNeighborhood(raw: Neighborhood): Neighborhood {
  return {
    ...raw,
    latitude: Number(raw.latitude),
    longitude: Number(raw.longitude),
  };
}

export async function getCities(): Promise<City[]> {
  const { data } = await apiFetch<ApiCollection<City>>("/cities", taggedCache("cities"));
  return data;
}

export async function getNeighborhoods(cityId?: number): Promise<Neighborhood[]> {
  const query = cityId !== undefined ? `?city_id=${cityId}` : "";
  const { data } = await apiFetch<ApiCollection<Neighborhood>>(`/neighborhoods${query}`, taggedCache("neighborhoods"));
  return data.map(normalizeNeighborhood);
}

export async function getDeliveryEstimate(
  neighborhoodId: number,
  itemCount = 1
): Promise<DeliveryEstimate> {
  return apiFetch<DeliveryEstimate>(
    `/delivery/estimate?neighborhood_id=${neighborhoodId}&item_count=${itemCount}`
  );
}

export interface DeliveryFeeRange {
  min_fee: number;
  max_fee: number;
}

// Lowest/highest fee any order can be charged (the admin's min/max caps),
// for the product pages' structured data (shippingDetails). Tagged so a
// save in the admin's delivery settings refreshes it right away.
export async function getDeliveryFeeRange(): Promise<DeliveryFeeRange> {
  const { data } = await apiFetch<ApiResource<DeliveryFeeRange>>("/delivery/fee-range", taggedCache("delivery"));
  return { min_fee: Number(data.min_fee), max_fee: Number(data.max_fee) };
}

/**
 * Delivery fee to an exact point (the shopper's GPS position or the pin they
 * placed on the map), for the items in their own cart — the same
 * computation the checkout itself runs on shipping_latitude/longitude.
 * Throws OutOfDeliveryZoneError past the admin-set maximum distance.
 */
export async function quoteDelivery(token: string, latitude: number, longitude: number): Promise<DeliveryEstimate> {
  return authedFetch<DeliveryEstimate>("/delivery/quote", token, {
    method: "POST",
    body: JSON.stringify({ latitude, longitude }),
  });
}

// Cart routes all require auth (API.md §4) — each call takes the Bearer
// token explicitly rather than reading it from storage here, so this module
// stays free of any localStorage/session dependency (lib/auth.ts owns that).
async function authedFetch<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  // FormData (avatar upload) must NOT get an explicit Content-Type — the
  // browser sets its own, including the multipart boundary. Forcing
  // application/json here would silently break the upload server-side.
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
  const res = await fetchOrThrow(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      ...(init.body && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });

  if (!res.ok) {
    // A 401 on an authenticated call means the token itself is dead — not
    // something any individual caller should have to notice and react to on
    // its own (previously most just .catch(() => {})'d it, leaving the UI
    // looking logged-in while every authenticated action silently failed).
    // Centralized here since every authenticated request goes through this
    // one function.
    if (res.status === 401) notifySessionExpired();
    const body = await res.json().catch(() => null);
    if (res.status === 409 && body?.code === "pending_payment_in_progress" && body.pending_payment) {
      throw new PendingPaymentConflictError(body.message ?? "", body.pending_payment as PendingPaymentInfo);
    }
    const outOfZone = res.status === 422 ? outOfZoneFrom(body) : null;
    if (outOfZone) throw outOfZone;
    throw new ApiValidationError(body?.message ?? `API ${path} -> ${res.status}`, body?.errors ?? {}, res.status);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

function normalizeCartItem(raw: CartItemLine): CartItemLine {
  return {
    ...raw,
    product: normalizeProduct(raw.product),
    variant: raw.variant ? normalizeVariant(raw.variant) : null,
  };
}

function normalizeCart(raw: Cart): Cart {
  return { ...raw, items: raw.items.map(normalizeCartItem) };
}

export async function getCart(token: string): Promise<Cart> {
  const { data } = await authedFetch<ApiResource<Cart>>("/cart", token);
  return normalizeCart(data);
}

export interface CouponPreview {
  code: string;
  discount_amount: number;
}

// Preview-only: applies the exact same Coupon::isValidFor()/calculateDiscount()
// logic the real /checkout endpoint uses, so this can never promise a
// discount checkout wouldn't also grant. Throws ApiValidationError (422)
// with an `errors.code` message when the coupon is invalid/expired/unmet.
export async function validateCoupon(token: string, code: string, subtotal: number): Promise<CouponPreview> {
  return authedFetch<CouponPreview>("/coupons/validate", token, {
    method: "POST",
    body: JSON.stringify({ code, subtotal }),
  });
}

export async function addCartItem(
  token: string,
  productId: number,
  quantity: number,
  variantId?: number
): Promise<Cart> {
  const { data } = await authedFetch<ApiResource<Cart>>("/cart/items", token, {
    method: "POST",
    body: JSON.stringify({ product_id: productId, product_variant_id: variantId, quantity }),
  });
  return normalizeCart(data);
}

export async function updateCartItem(token: string, cartItemId: number, quantity: number): Promise<Cart> {
  const { data } = await authedFetch<ApiResource<Cart>>(`/cart/items/${cartItemId}`, token, {
    method: "PUT",
    body: JSON.stringify({ quantity }),
  });
  return normalizeCart(data);
}

// Reviews work without an account — on purpose, so a first-time visitor
// isn't turned away by a login wall just to leave a comment. The route is
// public, but a signed-in shopper is still attributed to their own account
// when a token is available (see ReviewController::store), hence the
// Authorization header only going out when one was actually passed in.
async function optionalAuthFetch<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const res = await fetchOrThrow(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiValidationError(body?.message ?? `API ${path} -> ${res.status}`, body?.errors ?? {}, res.status);
  }

  return res.json();
}

// One review per signed-in shopper per product (ReviewController::store
// 422s on a second attempt from the same account) — not enforced for
// guests, who have no stable identity to check against. Starts unapproved
// (is_approved defaults false) either way, so it won't show up in
// getProductReviews() until an admin moderates it. guestName is required by
// the backend only when token is null.
export async function submitReview(
  productId: number,
  payload: { rating: number; comment?: string; guestName?: string },
  token: string | null = null
): Promise<Review> {
  const { data } = await optionalAuthFetch<ApiResource<Review>>(`/products/${productId}/reviews`, token, {
    method: "POST",
    body: JSON.stringify({ rating: payload.rating, comment: payload.comment, guest_name: payload.guestName }),
  });
  return data;
}

export async function removeCartItem(token: string, cartItemId: number): Promise<void> {
  await authedFetch<void>(`/cart/items/${cartItemId}`, token, { method: "DELETE" });
}

export async function clearCart(token: string): Promise<void> {
  await authedFetch<void>("/cart", token, { method: "DELETE" });
}

function normalizeWarehouse(raw: Warehouse): Warehouse {
  return { ...raw, latitude: Number(raw.latitude), longitude: Number(raw.longitude) };
}

export async function getWarehouses(): Promise<Warehouse[]> {
  const { data } = await apiFetch<ApiCollection<Warehouse>>("/warehouses", taggedCache("warehouses"));
  return data.map(normalizeWarehouse);
}

function normalizeOrderItem(raw: OrderItemLine): OrderItemLine {
  return {
    ...raw,
    product: normalizeProduct(raw.product),
    variant: raw.variant ? normalizeVariant(raw.variant) : null,
    unit_price: Number(raw.unit_price),
  };
}

// total_amount/discount_amount/delivery_fees/shipping_lat+long/payment.amount
// are raw `decimal` Eloquent attributes (strings), unlike Cart's, whose
// totals are PHP-computed at request time and already come through as
// numbers — see OrderResource/PaymentResource vs CartResource.
function normalizeOrder(raw: Order): Order {
  return {
    ...raw,
    total_amount: Number(raw.total_amount),
    discount_amount: Number(raw.discount_amount),
    delivery_fees: Number(raw.delivery_fees),
    shipping_latitude: raw.shipping_latitude !== null ? Number(raw.shipping_latitude) : null,
    shipping_longitude: raw.shipping_longitude !== null ? Number(raw.shipping_longitude) : null,
    warehouse: raw.warehouse ? normalizeWarehouse(raw.warehouse) : null,
    items: raw.items.map(normalizeOrderItem),
    payment: { ...raw.payment, amount: Number(raw.payment.amount) },
  };
}

// Shared shape for both delivery_method branches (API.md §6) — the fields
// that don't apply to the chosen branch are simply omitted, not sent as
// null/undefined keys.
export type CheckoutPayload =
  | {
      delivery_method: "livraison";
      shipping_address: string;
      shipping_phone: string;
      shipping_latitude: number;
      shipping_longitude: number;
      payment_method: ApiPaymentMethod;
      payment_phone?: string;
      delivery_note?: string;
      coupon_code?: string;
      /** The shopper chose to abandon an earlier payment request still active (PendingPaymentDialog). */
      replace_pending?: boolean;
      /** The shopper's language: the card payment page sends them back to it. */
      locale?: "fr" | "en";
    }
  | {
      delivery_method: "retrait";
      warehouse_id: number;
      shipping_phone: string;
      payment_method: ApiPaymentMethod;
      payment_phone?: string;
      delivery_note?: string;
      coupon_code?: string;
      replace_pending?: boolean;
      locale?: "fr" | "en";
    };

// Which online payment methods the checkout can offer right now — depends
// on the aggregator active in the admin (card only with Campay) — and how
// mobile money is completed. Fetched by the checkout only, never cached: an
// admin switching aggregators must take effect for the very next shopper.
export async function getPaymentOptions(): Promise<PaymentOptions> {
  const { data } = await apiFetch<ApiResource<PaymentOptions>>("/payment-options");
  return data;
}

export async function placeOrder(token: string, payload: CheckoutPayload): Promise<Order> {
  const { data } = await authedFetch<ApiResource<Order>>("/checkout", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return normalizeOrder(data);
}

export async function getOrders(token: string): Promise<Order[]> {
  const { data } = await authedFetch<ApiCollection<Order>>("/orders", token);
  return data.map(normalizeOrder);
}

export async function getOrder(token: string, orderId: number): Promise<Order> {
  const { data } = await authedFetch<ApiResource<Order>>(`/orders/${orderId}`, token);
  return normalizeOrder(data);
}

// Looks an order up by its reference (not its numeric id) and 403s if it
// doesn't belong to the caller — used by the checkout confirmation screen to
// verify the reference from the URL is real before showing a "your order is
// confirmed" screen for it (see CheckoutConfirmationStep).
export async function getOrderByReference(token: string, reference: string): Promise<Order> {
  const { data } = await authedFetch<ApiResource<Order>>(`/orders/reference/${encodeURIComponent(reference)}`, token);
  return normalizeOrder(data);
}

// Re-checks an online order's payment status with its aggregator (or
// retries starting the payment if that step failed during checkout). Called
// from the payment-return page, the "confirm on your phone" screen's polling
// and every "pay now/retry" button.
// force=true means "the shopper explicitly clicked pay now/retry" rather
// than an automatic status re-check: the backend always starts a fresh
// payment (a new hosted-page session, or a new prompt sent to the phone)
// instead of trusting the stored one. paymentPhone sends that new mobile
// money prompt to a different number — while the previous prompt can still
// be validated, only once the shopper confirmed (replacePending, after a
// PendingPaymentConflictError).
export async function refreshOrderPayment(
  token: string,
  orderReference: string,
  force = false,
  paymentPhone?: string,
  replacePending = false
): Promise<Order> {
  const { data } = await authedFetch<ApiResource<Order>>(
    `/orders/${encodeURIComponent(orderReference)}/payment/refresh`,
    token,
    {
      method: "POST",
      body: JSON.stringify({
        force,
        ...(paymentPhone ? { payment_phone: paymentPhone } : {}),
        ...(replacePending ? { replace_pending: true } : {}),
      }),
    }
  );
  return normalizeOrder(data);
}

export type AddressPayload = {
  label?: string | null;
  recipient_name: string;
  recipient_phone: string;
  country?: string;
  region?: string | null;
  ville: string;
  quartier?: string | null;
  address_line?: string | null;
  postal_code?: string | null;
  is_default?: boolean;
};

export async function getAddresses(token: string): Promise<Address[]> {
  const { data } = await authedFetch<ApiCollection<Address>>("/addresses", token);
  return data;
}

export async function createAddress(token: string, payload: AddressPayload): Promise<Address> {
  const { data } = await authedFetch<ApiResource<Address>>("/addresses", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return data;
}

export async function updateAddress(
  token: string,
  addressId: number,
  payload: Partial<AddressPayload>
): Promise<Address> {
  const { data } = await authedFetch<ApiResource<Address>>(`/addresses/${addressId}`, token, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  return data;
}

export async function deleteAddress(token: string, addressId: number): Promise<void> {
  await authedFetch<void>(`/addresses/${addressId}`, token, { method: "DELETE" });
}

export type TicketPayload = {
  subject: string;
  category: string;
  priority: TicketPriority;
  message?: string | null;
};

export async function getMyTickets(token: string): Promise<Ticket[]> {
  const { data } = await authedFetch<ApiCollection<Ticket>>("/tickets", token);
  return data;
}

export async function createTicket(token: string, payload: TicketPayload): Promise<Ticket> {
  const { data } = await authedFetch<ApiResource<Ticket>>("/tickets", token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return data;
}

export async function getFavorites(token: string): Promise<Favorite[]> {
  const { data } = await authedFetch<ApiCollection<Favorite>>("/favorites", token);
  return data;
}

export async function addFavorite(token: string, productId: number): Promise<void> {
  await authedFetch<void>(`/favorites/${productId}`, token, { method: "POST" });
}

export async function removeFavorite(token: string, productId: number): Promise<void> {
  await authedFetch<void>(`/favorites/${productId}`, token, { method: "DELETE" });
}

export type DevicePlatform = "android" | "ios" | "web";

export async function registerDeviceToken(
  token: string,
  deviceToken: string,
  platform: DevicePlatform
): Promise<void> {
  await authedFetch<void>("/device-tokens", token, {
    method: "POST",
    body: JSON.stringify({ token: deviceToken, platform }),
  });
}

export async function unregisterDeviceToken(token: string, deviceToken: string): Promise<void> {
  await authedFetch<void>("/device-tokens", token, {
    method: "DELETE",
    body: JSON.stringify({ token: deviceToken }),
  });
}

// In-app notification inbox — distinct from the device-token push system
// above (that one's for waking a closed app; this one's the persisted,
// readable "Tout"/"Non lu" list).
export async function getNotifications(token: string, unreadOnly = false): Promise<AppNotification[]> {
  const query = unreadOnly ? "?unread=1" : "";
  const { data } = await authedFetch<ApiCollection<AppNotification>>(`/notifications${query}`, token);
  return data;
}

export async function markNotificationRead(token: string, id: number): Promise<AppNotification> {
  const { data } = await authedFetch<ApiResource<AppNotification>>(`/notifications/${id}/read`, token, {
    method: "POST",
  });
  return data;
}

export async function markAllNotificationsRead(token: string): Promise<void> {
  await authedFetch<void>("/notifications/read-all", token, { method: "POST" });
}
