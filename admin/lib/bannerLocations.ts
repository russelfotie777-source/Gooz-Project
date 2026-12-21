// Every banner slot of the site, in page order — mirrors Banner::LOCATIONS
// in the backend (where each one is displayed: the frontend's HomePage,
// CategoryPage and ProductPage).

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

export type BannerLinkType = "none" | "internal" | "external" | "product";

export type BannerSlot = {
  value: BannerLocation;
  label: string;
  /** Where it shows on the site and how several banners are displayed. */
  where: string;
  /** Recommended image size. */
  size: string;
  /** Size of the optional phone image, when the slot uses one. */
  mobileSize?: string;
  /** The hero carousels can draw the title/description over the image. */
  overlay?: boolean;
  /** Old slots no page displays any more: hidden unless something is in them. */
  legacy?: boolean;
};

export const BANNER_SLOTS: BannerSlot[] = [
  {
    value: "homepage",
    label: "Accueil — carrousel principal",
    where: "Grand carrousel en haut de l'accueil (ordinateur), après la diapositive Shopitech. Aussi ajouté aux cartes mobiles.",
    size: "1600 px de large (recadrée)",
    overlay: true,
  },
  {
    value: "homepage_mobile",
    label: "Accueil — cartes mobiles",
    where: "Cartes qui défilent en haut de l'accueil et des catégories sur téléphone.",
    size: "660 × 990 px (portrait 2:3)",
  },
  {
    value: "homepage_ad_1",
    label: "Accueil — encart latéral 1",
    where: "Encart en haut à droite (ordinateur). Vide : la carte « Vente flash » s'affiche.",
    size: "600 × 300 px",
  },
  {
    value: "homepage_ad_2",
    label: "Accueil — encart latéral 2",
    where: "Encart en bas à droite (ordinateur). Vide : la carte « Boîte mystère » s'affiche.",
    size: "600 × 300 px",
  },
  {
    value: "home_strip",
    label: "Accueil — 3 bandeaux",
    where: "Trois bandeaux côte à côte sous « Produits populaires ».",
    size: "600 × 220 px",
  },
  {
    value: "home_promo",
    label: "Accueil — carrousel promo",
    where: "Carrousel automatique avant « Méga offres du jour ».",
    size: "1200 × 400 px",
  },
  {
    value: "home_promo_side",
    label: "Accueil — panneau à côté du carrousel promo",
    where: "Panneau fixe à droite du carrousel promo (ordinateur, GIF animé possible). Seule la première bannière s'affiche.",
    size: "600 × 660 px",
  },
  {
    value: "home_wide",
    label: "Accueil — grande bannière",
    where: "Bannière pleine largeur après « Méga offres du jour ».",
    size: "1600 × 220 px",
    mobileSize: "800 × 300 px",
  },
  {
    value: "home_deal",
    label: "Accueil — 2 bannières offres",
    where: "Deux bannières côte à côte après « Meilleures ventes ».",
    size: "900 × 300 px",
  },
  {
    value: "promo_banner",
    label: "Bannière pub (accueil + catégories)",
    where: "Bannière publicitaire en bas de l'accueil et des pages catégorie.",
    size: "1600 × 143 px",
  },
  {
    value: "category",
    label: "Pages catégorie — carrousel",
    where: "Grand carrousel en haut des pages catégorie (ordinateur).",
    size: "1600 px de large (recadrée)",
    overlay: true,
  },
  {
    value: "product",
    label: "Fiche produit — bannière pub",
    where: "Bannière en haut des fiches produit (ordinateur).",
    size: "1600 × 293 px",
  },
  {
    value: "search",
    label: "Recherche (non affiché)",
    where: "Aucune page n'affiche cet emplacement : déplacez ces bannières ailleurs.",
    size: "—",
    legacy: true,
  },
  {
    value: "checkout",
    label: "Paiement (non affiché)",
    where: "Aucune page n'affiche cet emplacement : déplacez ces bannières ailleurs.",
    size: "—",
    legacy: true,
  },
];

export function bannerSlot(location: string): BannerSlot | undefined {
  return BANNER_SLOTS.find((slot) => slot.value === location);
}

export function isBannerLocation(value: string | null): value is BannerLocation {
  return !!value && BANNER_SLOTS.some((slot) => slot.value === value);
}
