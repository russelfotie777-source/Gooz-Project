// Mirrors backend/app/Http/Resources/*.php exactly, so swapping mock data
// for a real `fetch` call later requires no shape changes. See API.md.

export interface City {
  id: number;
  name: string;
}

export interface Neighborhood {
  id: number;
  city_id: number;
  name: string;
  latitude: number;
  longitude: number;
}

export interface DeliveryEstimate {
  delivery_fee: number;
  distance_km: number;
  warehouse: {
    id: number;
    name: string;
  };
}

export interface Brand {
  id: number;
  name: string;
  slug: string;
  logo: string | null;
  country_origin: string | null;
}

/** As the brand endpoints send it: Brand plus the brand page's
 *  introduction (description = French). Only lib/api.ts sees this shape —
 *  see getBrands(). Brands embedded in products don't carry it at all. */
export interface BrandWithIntro extends Brand {
  description: string | null;
  description_en: string | null;
}

/** Flat — categories no longer nest under a parent (backend dropped parent_id). */
export interface Category {
  id: number;
  name: string;
  /** English name for the /en pages — null/absent = not translated yet (see lib/localize.ts). */
  name_en?: string | null;
  slug: string;
  image: string | null;
  is_active: boolean;
  /** Active products in this category — only on the public /categories listing. */
  products_count?: number;
  updated_at: string;
}

/** As the API sends it: Category plus the category page's introduction,
 *  one per site language. Only lib/api.ts sees this shape — see
 *  getCategories() for why the texts are stripped everywhere else. */
export interface CategoryWithIntro extends Category {
  description: string | null;
  description_en: string | null;
}

export interface ProductImage {
  id: number;
  image_url: string;
  /** Grid/card-sized variant (~400px) — null for images uploaded before this existed. */
  thumbnail_url: string | null;
  is_primary: boolean;
  alt_text: string | null;
  product_variant_id: number | null;
}

export interface ProductVariant {
  id: number;
  product_id: number;
  name: string | null;
  /** Server-computed: name, else "size · color · material", else null. */
  display_name: string | null;
  size: string | null;
  color: string | null;
  material: string | null;
  base_price: number;
  promo_price: number | null;
  is_promotion: boolean;
  /** Already computed server-side: promo_price if is_promotion, else base_price. Don't recompute. */
  price: number;
  cost_price: number | null;
  tax_rate: number | null;
  barcode: string | null;
  is_active: boolean;
  images: ProductImage[];
  stock_quantity?: number;
}

export interface User {
  id: number;
  name: string;
  // Nullable because a social sign-in (Google/Facebook via Firebase) creates
  // the account before a phone number is known — see socialLogin() /
  // CompletePhoneModal, which collects it as a follow-up step.
  phone: string | null;
  // The Firebase-account identifier (sign-in mode "email") — null for
  // phone+password accounts.
  email: string | null;
  // Optional, phone+password accounts only: lets "mot de passe oublié"
  // (ForgotPasswordPhoneModal) send a reset link somewhere. See
  // backend's AuthController::forgotPassword.
  recovery_email: string | null;
  // Full URL to the uploaded photo, or null to show the app's default
  // placeholder avatar — see AuthController::updateAvatar/deleteAvatar.
  avatar: string | null;
  role: "customer" | "admin" | "delivery";
  is_active: boolean;
  created_at: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export interface ProductSpecification {
  label: string;
  value: string;
}

export interface Product {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  /** Short SEO summary for <meta name="description">/Open Graph — distinct from the long on-page `description`. Falls back to it when empty. */
  meta_description: string | null;
  /** Admin-authored label/value rows for the "Spécifications" accordion — set from the admin product form, not derived from other fields. */
  specifications: ProductSpecification[];
  /** Admin-authored free text for the "Détails du produit" accordion. */
  product_details: string | null;
  /** Admin-authored free text for the "Plus d'information" accordion. */
  more_info: string | null;
  /** English versions of the texts above, for the /en pages — null/empty =
   *  not translated yet. Never read them directly in a component: go
   *  through localizeProduct() (lib/localize.ts), which handles the fallback. */
  name_en?: string | null;
  description_en?: string | null;
  meta_description_en?: string | null;
  specifications_en?: ProductSpecification[];
  product_details_en?: string | null;
  more_info_en?: string | null;
  /** Cheapest variant's effective price (promo if on sale, else base). Null if the product has no variants loaded/at all. */
  price_from: number | null;
  reference: string;
  is_active: boolean;
  brand?: Brand;
  categories?: Category[];
  images: ProductImage[];
  variants: ProductVariant[];
  stock_quantity?: number;
  created_at: string;
  updated_at: string;
}

/** conseil = "Astuces", guide = "Guides d'achat", actualite = "Actualités" (backend Article::TYPES). */
export type ArticleType = "conseil" | "guide" | "actualite";

export interface ArticleFaqItem {
  question: string;
  answer: string;
}

/** A blog article as the listing sends it (see backend ArticleResource).
 *  Texts are Markdown (lib/markdown.ts). Never read the *_en fields in a
 *  component: go through localizeArticle() (lib/localize.ts). */
export interface ArticleSummary {
  id: number;
  type: ArticleType;
  title: string;
  title_en: string | null;
  slug: string;
  excerpt: string | null;
  excerpt_en: string | null;
  meta_description: string | null;
  meta_description_en: string | null;
  cover_image: string | null;
  /** English title and body both written: the /en page is really English. */
  is_translated: boolean;
  published_at: string;
  updated_at: string;
}

/** One article with its body, FAQ and recommended products (ArticleDetailResource). */
export interface Article extends ArticleSummary {
  content: string;
  content_en: string | null;
  faq: ArticleFaqItem[];
  faq_en: ArticleFaqItem[];
  products: Product[];
}

export interface Review {
  id: number;
  user: Pick<User, "id" | "name"> | null;
  /** Set only when `user` is null — a review left without an account. */
  guest_name: string | null;
  product_id: number;
  rating: number;
  comment: string | null;
  is_approved: boolean;
  created_at: string;
}

/** Every approved review of a product, not just the page of them loaded
 *  (see ReviewController::index's `summary`). `average` is null with no
 *  approved review yet. */
export interface ReviewSummary {
  average: number | null;
  count: number;
}

export interface ProductReviews {
  /** The latest approved reviews (first page). */
  items: Review[];
  summary: ReviewSummary;
}

export interface AppPromoImage {
  id: number;
  image: string;
  is_active: boolean;
  position: number;
}

export interface AppPromoSetting {
  is_active: boolean;
  images: AppPromoImage[];
}

/** Admin-picked products for the two homepage ad-column cards (see
 *  Admin\HomepageAdSettingController) — either can be null (no pick yet),
 *  in which case the frontend falls back to an automatic choice. */
export interface HomepageAdSetting {
  flash_sacrifice_product: Product | null;
  mystery_box_product: Product | null;
}

/** Every banner slot of the site — see Banner::LOCATIONS in the backend. */
export type BannerLocation =
  | "homepage"
  | "homepage_mobile"
  | "homepage_ad_1"
  | "homepage_ad_2"
  | "home_strip"
  | "home_promo"
  | "home_promo_side"
  | "home_wide"
  | "home_deal"
  | "promo_banner"
  | "category"
  | "product"
  | "search"
  | "checkout";

export interface Banner {
  id: number;
  title: string;
  description: string | null;
  show_overlay: boolean;
  image: string;
  /** Optional narrower image for phones (<640px). */
  mobile_image: string | null;
  /** internal: a path of this site ("/boutique", "#nouveautes"). */
  link_url: string | null;
  link_type: "none" | "internal" | "external" | "product";
  product: Product | null;
  location: BannerLocation;
  position: number;
  /** null = no limit. */
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
}

export interface Announcement {
  id: number;
  text: string;
  icon: string | null;
  link_url: string | null;
  position: number;
}

interface HomepageSectionBase {
  id: number;
  display_title: string;
  slug: string;
  description: string | null;
  display_layout: "horizontal_list" | "grid";
  show_title: boolean;
  show_view_all: boolean;
  view_all_url: string;
}

// content_type discriminates what HomepageSectionController::present()
// actually resolved this section to — category_list/brand_list strategies
// return categories/brands, not products, so the frontend has to switch on
// this rather than always expecting a product list.
export type HomepageSection =
  | (HomepageSectionBase & { content_type: "products"; products: Product[] })
  | (HomepageSectionBase & { content_type: "categories"; categories: Category[] })
  | (HomepageSectionBase & { content_type: "brands"; brands: Brand[] });

export interface Favorite {
  id: number;
  product: Product;
  created_at: string;
}

// Named AppNotification, not Notification — that name is already the
// browser's own global (Notification API), used elsewhere in lib/firebase.
export interface AppNotification {
  id: number;
  title: string;
  body: string | null;
  type: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface Address {
  id: number;
  user_id: number;
  label: string | null;
  recipient_name: string;
  recipient_phone: string;
  country: string;
  region: string | null;
  ville: string;
  quartier: string | null;
  address_line: string | null;
  postal_code: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export type TicketPriority = "basse" | "moyenne" | "haute" | "urgente";
export type TicketStatus = "ouvert" | "en_cours" | "résolu" | "fermé";

export interface Ticket {
  id: number;
  user_id: number;
  subject: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  message: string | null;
  assigned_to_id: number | null;
  assigned_to: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CartItemLine {
  id: number;
  product: Product;
  variant: ProductVariant | null;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface Cart {
  id: number;
  items: CartItemLine[];
  total: number;
}

export interface Warehouse {
  id: number;
  name: string;
  region: string;
  ville: string;
  quartier: string;
  latitude: number;
  longitude: number;
  phone: string;
  is_active: boolean;
}

/** The real API's own enums (API.md §6) — distinct from the simplified
 * "domicile"/"agence" and "cash"/"online" values the checkout UI uses
 * internally; CheckoutContext maps between the two at submit time. */
export type ApiDeliveryMethod = "livraison" | "retrait";
export type ApiPaymentMethod = "carte" | "mobile_money" | "paypal" | "espèces";
export type OrderStatus = "en_attente" | "confirmée" | "en_préparation" | "expédiée" | "livrée" | "annulée";
export type PaymentStatus = "en_attente" | "payé" | "échoué" | "remboursé";
export type PaymentFlow = "redirect" | "push";

/** GET /payment-options — what the checkout can offer with the aggregator
 *  currently active in the admin. */
export interface PaymentOptions {
  online_methods: ApiPaymentMethod[];
  mobile_money_flow: PaymentFlow;
}

/** A payment request the shopper can still validate, standing in the way of
 *  a new checkout or a prompt to another number (HTTP 409 from the backend,
 *  see PendingPaymentConflictException). */
export interface PendingPaymentInfo {
  order_reference: string;
  amount: number;
  payment_method: ApiPaymentMethod;
  provider: string | null;
  flow: PaymentFlow | null;
  /** Number the earlier prompt went to (237XXXXXXXXX). */
  payment_phone: string | null;
  retry_available_at: string | null;
}

export interface OrderItemLine {
  product: Product;
  variant: ProductVariant | null;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface Order {
  id: number;
  order_reference: string;
  status: OrderStatus;
  total_amount: number;
  discount_amount: number;
  coupon_code: string | null;
  delivery_fees: number;
  delivery_method: ApiDeliveryMethod;
  shipping_address: string | null;
  shipping_phone: string;
  shipping_latitude: number | null;
  shipping_longitude: number | null;
  warehouse: Warehouse | null;
  items: OrderItemLine[];
  payment: {
    amount: number;
    payment_method: ApiPaymentMethod;
    payment_status: PaymentStatus;
    transaction_reference?: string | null;
    /** The aggregator's hosted payment page (Maviance, Campay card) — the
     *  shopper is redirected there right after checkout when set. */
    checkout_url: string | null;
    /** Payment aggregator that handled this payment ("enkap" | "campay"). */
    provider?: string | null;
    /** "redirect": paid on the aggregator's page; "push": confirmed on the
     *  shopper's phone (Campay mobile money), never leaving the site. */
    flow?: PaymentFlow | null;
    /** Mobile money number the payment request was sent to (237XXXXXXXXX). */
    payment_phone?: string | null;
    /** e.g. "*126# for MTN or #150*50# for ORANGE" (Campay). */
    ussd_code?: string | null;
    /** Why the payment couldn't be started (e.g. a non-MTN/Orange number). */
    initiation_error?: string | null;
    /** When a new prompt to the same number becomes possible (ISO date) —
     *  null when nothing holds a retry back. Drives the "Renvoyer" countdown. */
    retry_available_at?: string | null;
  };
  delivery: { delivery_status: string; tracking_code: string } | null;
  created_at: string;
}
