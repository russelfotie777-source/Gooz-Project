"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  ApiValidationError,
  type CheckoutPayload,
  getAddresses,
  getCart,
  getCities,
  getDeliveryEstimate,
  getNeighborhoods,
  getPaymentOptions,
  getWarehouses,
  isUnauthorized,
  OutOfDeliveryZoneError,
  PendingPaymentConflictError,
  placeOrder as apiPlaceOrder,
  quoteDelivery,
  validateCoupon as apiValidateCoupon,
} from "@/lib/api";
import { getSession } from "@/lib/auth";
import { reverseGeocode } from "@/lib/geocode";
import { normalizePhone, isValidEmail, isValidMomoPhone, isValidPhone } from "@/lib/checkoutValidation";
import { notifyCartUpdated } from "@/lib/cartEvents";
import { persistCouponCode, readPersistedCouponCode } from "@/lib/coupon";
import { useDictionary, useLang } from "@/lib/i18n/I18nProvider";
import { showToast } from "@/lib/toast";
import type {
  Address,
  ApiPaymentMethod,
  CartItemLine,
  City,
  Neighborhood,
  Order,
  PaymentOptions,
  Warehouse,
} from "@/lib/types";

// Loose match on purpose: Address.ville/quartier are free text (the
// Adresses page has its own form, unconnected to the City/Neighborhood
// lookup tables checkout needs for delivery-fee pricing — see
// applySavedAddress below), so "Douala" and "douala " need to match the
// same City even though they're not byte-identical.
function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

export interface CheckoutFormData {
  nomComplet: string;
  telephone: string;
  whatsapp: string;
  email: string;
  adresse: string;
  instructions: string;
  cityId: string;
  neighborhoodId: string;
  /** When the shopper locates themselves on the map instead (locationMode
   *  "gps", their quartier isn't in the list): the quartier where the pin is
   *  — prefilled from the map (reverse geocoding), editable, required — and
   *  an optional landmark. */
  gpsQuartier: string;
  repere: string;
}

export type DeliveryMethod = "domicile" | "agence";
/** "online" = mobile money, "card" = bank card (only with an aggregator that takes cards). */
export type PaymentMethod = "cash" | "online" | "card";

// What the checkout offers until GET /payment-options answers (or if it
// fails): exactly the behavior from before several aggregators existed.
const DEFAULT_PAYMENT_OPTIONS: PaymentOptions = { online_methods: ["mobile_money"], mobile_money_flow: "redirect" };

const API_PAYMENT_METHOD: Record<PaymentMethod, ApiPaymentMethod> = {
  cash: "espèces",
  online: "mobile_money",
  card: "carte",
};
export type CartStatus = "loading" | "loggedOut" | "empty" | "ready" | "error";
/** How a home delivery is located: a listed ville + quartier, or a point on
 *  the map (GPS position and/or pin) for a quartier the list doesn't have. */
export type LocationMode = "list" | "gps";
export interface GeoPoint {
  lat: number;
  lng: number;
}
/** "outOfZone": further from every warehouse than the admin-set maximum. */
export type DeliveryStatus = "idle" | "loading" | "error" | "outOfZone";

const EMPTY_FORM: CheckoutFormData = {
  nomComplet: "",
  telephone: "",
  whatsapp: "",
  email: "",
  adresse: "",
  instructions: "",
  cityId: "",
  neighborhoodId: "",
  gpsQuartier: "",
  repere: "",
};

interface CheckoutContextValue {
  cartStatus: CartStatus;
  /** Re-runs the initial cart/cities/neighborhoods/warehouses load — for the retry button when cartStatus is "error". */
  retryLoad: () => void;
  items: CartItemLine[];
  subtotal: number;
  cities: City[];
  neighborhoods: Neighborhood[];
  warehouse: Warehouse | null;
  form: CheckoutFormData;
  setForm: (patch: Partial<CheckoutFormData>) => void;
  /** The shopper's saved address book (/adresses) — the default one (or the
   *  first, if none is marked default) is applied automatically once on
   *  load; this list lets the UI offer the others too. Empty for a
   *  first-time buyer, same as before this existed. */
  savedAddresses: Address[];
  /** Fills form from one of savedAddresses — ville/quartier are matched by
   *  name against cities/neighborhoods (see normalizeForMatch); a saved
   *  address whose city/quartier text doesn't match any known one still
   *  fills the rest (name/phone/street), just not those two selects. */
  applySavedAddress: (addressId: number) => void;
  /** Step 1 (contact details) is filled in correctly. Ville/quartier are not
   *  part of it any more: they're asked at the delivery step, and only for
   *  home delivery — see isDeliveryReady. */
  isAddressComplete: boolean;
  deliveryMethod: DeliveryMethod | null;
  /** A delivery method is chosen and, for home delivery, where to deliver:
   *  a ville and quartier from the list, or a point on the map plus a typed
   *  quartier/landmark (they price the delivery and make up the shipping
   *  address) — and that place is within the delivery zone. Pickup needs
   *  none of it. */
  isDeliveryReady: boolean;
  setDeliveryMethod: (method: DeliveryMethod) => void;
  locationMode: LocationMode;
  setLocationMode: (mode: LocationMode) => void;
  /** The point chosen on the map (locationMode "gps"), null until one is. */
  pin: GeoPoint | null;
  setPin: (point: GeoPoint) => void;
  /** The pin's quartier is being looked up (to prefill form.gpsQuartier). */
  quartierLookupPending: boolean;
  deliveryFee: number;
  deliveryStatus: DeliveryStatus;
  paymentMethod: PaymentMethod | null;
  setPaymentMethod: (method: PaymentMethod) => void;
  /** Online methods available right now (depends on the aggregator active in the admin). */
  paymentOptions: PaymentOptions;
  /** Mobile money number the payment request is sent to, when it's pushed
   *  straight to the phone (paymentOptions.mobile_money_flow === "push"). */
  paymentPhone: string;
  setPaymentPhone: (value: string) => void;
  /** A payment method is chosen and, if it needs one, a valid mobile money number. */
  isPaymentReady: boolean;
  /** The mobile money number is needed and what's typed isn't a Cameroonian MTN/Orange one. */
  paymentPhoneInvalid: boolean;
  coupon: string;
  setCoupon: (value: string) => void;
  couponStatus: "idle" | "checking" | "applied" | "invalid";
  couponError: string | null;
  discountAmount: number;
  applyCoupon: () => Promise<void>;
  total: number;
  orderNumber: string | null;
  /** The aggregator's hosted payment page (Maviance, Campay card) — set once an online order is created, when its payment goes through a redirect. */
  checkoutUrl: string | null;
  /** Throws PendingPaymentConflictError (no toast) when an earlier payment
   *  request of this cart can still be validated: the page asks the shopper,
   *  then calls again with replacePending if they chose to abandon it. */
  placeOrder: (options?: { replacePending?: boolean }) => Promise<Order>;
  /** Forgets the order just placed (e.g. it was cancelled) and goes back to an editable checkout. */
  clearOrder: () => void;
}

const CheckoutContext = createContext<CheckoutContextValue | null>(null);

// The order just placed lives in memory only (orderNumber below). Surviving
// a refresh of its confirmation is the URL's job — /checkout?commande=… on
// desktop, /checkout/confirmation/… on mobile — never a hidden store: the
// reference used to be kept in sessionStorage and restored on every visit,
// so coming back to /checkout to buy again (or to pay a cart whose payment
// never went through) showed an earlier order's confirmation instead of the
// checkout. A double submission is refused by the backend itself (it hands
// back the same order while its payment is in progress).
const LEGACY_LAST_ORDER_STORAGE_KEY = "shopitech-last-order";

function forgetLegacyLastOrder(): void {
  try {
    window.sessionStorage.removeItem(LEGACY_LAST_ORDER_STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing to forget either.
  }
}

// Real cart + real /checkout (API.md §6), gated on the same auth the cart
// itself requires — see cartStatus. The address form maps onto the API's
// richer shape at submit time: the free-text "adresse" field is combined
// with the selected quartier/ville into `shipping_address`, and the
// quartier's own stored lat/lng doubles as `shipping_latitude`/
// `shipping_longitude`. When the shopper's quartier isn't listed, they place
// a point on the map instead (locationMode "gps"): that point is sent as the
// coordinates, and their typed quartier/landmark goes into the address.
export function CheckoutProvider({ children }: { children: React.ReactNode }) {
  const dict = useDictionary();
  // Sent with the order: the card payment page sends the shopper back to
  // the return page in their own language, and the aggregator's own page
  // uses it too.
  const lang = useLang();
  const [cartStatus, setCartStatus] = useState<CartStatus>("loading");
  const [items, setItems] = useState<CartItemLine[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [warehouse, setWarehouse] = useState<Warehouse | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [form, setFormState] = useState<CheckoutFormData>(EMPTY_FORM);
  const [deliveryMethod, setDeliveryMethodState] = useState<DeliveryMethod | null>(null);
  // The last fee answer, tagged with the place it was asked for (see
  // deliveryKey): deliveryFee/deliveryStatus are derived from it below.
  const [deliveryQuote, setDeliveryQuote] = useState<{ key: string; fee: number; status: DeliveryStatus } | null>(
    null
  );
  const [locationMode, setLocationMode] = useState<LocationMode>("list");
  const [pin, setPin] = useState<GeoPoint | null>(null);
  // Reverse-geocoding answer for the pin (see the effect below), tagged
  // with the pin it was for; its city goes into the shipping address.
  const [pinPlace, setPinPlace] = useState<{ key: string; city: string | null } | null>(null);
  const [paymentChoice, setPaymentMethod] = useState<PaymentMethod | null>(null);
  const [paymentOptions, setPaymentOptions] = useState<PaymentOptions>(DEFAULT_PAYMENT_OPTIONS);
  // Card chosen, but the active aggregator doesn't take cards (options
  // loaded late, or switched by the admin meanwhile): treated as no choice.
  const paymentMethod: PaymentMethod | null =
    paymentChoice === "card" && !paymentOptions.online_methods.includes("carte") ? null : paymentChoice;
  // null = not edited by the shopper yet: follows the delivery phone.
  const [paymentPhoneInput, setPaymentPhoneInput] = useState<string | null>(null);
  // Prefilled from whatever the customer already applied on the cart page
  // (see lib/coupon.ts) — without this, a coupon validated in the cart
  // would silently vanish by the time checkout loads.
  // Both start empty/null rather than reading sessionStorage synchronously:
  // this component is server-rendered too, where sessionStorage doesn't
  // exist, so seeding the initial state from it here would make the very
  // first client render disagree with the server-rendered HTML (hydration
  // mismatch). Rehydrated from storage in the mount effect below instead,
  // once we're definitely client-side.
  const [coupon, setCouponState] = useState("");
  const [couponStatus, setCouponStatus] = useState<"idle" | "checking" | "applied" | "invalid">("idle");
  const [couponError, setCouponError] = useState<string | null>(null);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);

  function loadCart() {
    const session = getSession();
    if (!session) {
      setCartStatus("loggedOut");
      return;
    }

    setCartStatus("loading");

    // Prefill from the logged-in user's own profile. Only runs once on
    // mount, so it never clobbers anything the shopper has since typed.
    setForm({ nomComplet: session.user.name, telephone: session.user.phone ?? "" });

    Promise.all([
      getCart(session.token),
      getCities(),
      getNeighborhoods(),
      getWarehouses(),
      getAddresses(session.token),
    ])
      .then(([cart, citiesData, neighborhoodsData, warehousesData, addressesData]) => {
        setItems(cart.items);
        setCities(citiesData);
        setNeighborhoods(neighborhoodsData);
        setWarehouse(warehousesData.find((w) => w.is_active) ?? warehousesData[0] ?? null);
        setSavedAddresses(addressesData);
        setCartStatus(cart.items.length === 0 ? "empty" : "ready");

        // Only on this first load, before the shopper has had a chance to
        // type anything — applyAddressFields below is also reachable later
        // (applySavedAddress) to switch to a different saved address.
        const defaultAddress = addressesData.find((a) => a.is_default) ?? addressesData[0] ?? null;
        if (defaultAddress) applyAddressFields(defaultAddress, citiesData, neighborhoodsData);
      })
      // Of these five calls, only getCart and getAddresses are
      // authenticated (same token either way) — so a 401 here can only mean
      // the session really is dead. Anything else (offline, the backend
      // being down, a 500 from any of the public endpoints) is a technical
      // failure, not a logged-out shopper, and shouldn't be treated like
      // one mid-checkout.
      .catch((err) => setCartStatus(isUnauthorized(err) ? "loggedOut" : "error"));
  }

  // loadCart calls applyAddressFields, a plain function (not useCallback)
  // redeclared every render — exhaustive-deps wants it listed, but it only
  // reads its own params, never anything from this render's closure, so
  // there's nothing to actually go stale. Run-once-on-mount is the intent
  // either way.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadCart, []);

  // Separate from loadCart on purpose: a failure here must never block the
  // checkout — it just keeps the default (mobile money via redirect).
  useEffect(() => {
    getPaymentOptions()
      .then(setPaymentOptions)
      .catch(() => setPaymentOptions(DEFAULT_PAYMENT_OPTIONS));
  }, []);

  useEffect(() => {
    forgetLegacyLastOrder();
    const persistedCoupon = readPersistedCouponCode();
    if (persistedCoupon) setCouponState(persistedCoupon);
  }, []);

  function setForm(patch: Partial<CheckoutFormData>) {
    setFormState((current) => ({ ...current, ...patch }));
  }

  function applyAddressFields(address: Address, citiesList: City[], neighborhoodsList: Neighborhood[]) {
    const city = citiesList.find((c) => normalizeForMatch(c.name) === normalizeForMatch(address.ville));
    const neighborhood =
      city && address.quartier
        ? neighborhoodsList.find(
            (n) => n.city_id === city.id && normalizeForMatch(n.name) === normalizeForMatch(address.quartier!)
          )
        : undefined;

    setForm({
      nomComplet: address.recipient_name,
      telephone: address.recipient_phone,
      adresse: address.address_line ?? "",
      cityId: city ? String(city.id) : "",
      neighborhoodId: neighborhood ? String(neighborhood.id) : "",
    });
  }

  function applySavedAddress(addressId: number) {
    const address = savedAddresses.find((a) => a.id === addressId);
    if (address) applyAddressFields(address, cities, neighborhoods);
  }

  function setDeliveryMethod(method: DeliveryMethod) {
    setDeliveryMethodState(method);
  }

  // The fee follows where the shopper wants delivery: the quartier picked
  // from the list, or the point placed on the map — both chosen at the
  // delivery step, after "Livraison à domicile", and changeable while that
  // method stays selected. Pickup is free. deliveryKey names that place
  // (null: nothing to price); an answer only counts for the key it was asked
  // for, so a slow response for a place the shopper has since changed never
  // shows, and the fee reads as "loading" until the current place's answer
  // arrives.
  const pinLat = pin?.lat;
  const pinLng = pin?.lng;
  const deliveryKey =
    deliveryMethod !== "domicile"
      ? null
      : locationMode === "list"
        ? form.neighborhoodId
          ? `quartier:${form.neighborhoodId}`
          : null
        : pinLat !== undefined && pinLng !== undefined
          ? `pin:${pinLat},${pinLng}`
          : null;

  useEffect(() => {
    if (!deliveryKey) return;

    let request: Promise<{ delivery_fee: number }>;
    if (locationMode === "list") {
      request = getDeliveryEstimate(Number(form.neighborhoodId));
    } else {
      const session = getSession();
      request = session
        ? quoteDelivery(session.token, pinLat as number, pinLng as number)
        : Promise.reject(new Error("quoteDelivery needs a session"));
    }

    let cancelled = false;
    request
      .then((estimate) => {
        if (!cancelled) setDeliveryQuote({ key: deliveryKey, fee: estimate.delivery_fee, status: "idle" });
      })
      .catch((err) => {
        if (cancelled) return;
        setDeliveryQuote({
          key: deliveryKey,
          fee: 0,
          status: err instanceof OutOfDeliveryZoneError ? "outOfZone" : "error",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [deliveryKey, locationMode, form.neighborhoodId, pinLat, pinLng]);

  const currentQuote = deliveryQuote && deliveryQuote.key === deliveryKey ? deliveryQuote : null;
  const deliveryFee = currentQuote?.fee ?? 0;
  const deliveryStatus: DeliveryStatus = !deliveryKey ? "idle" : (currentQuote?.status ?? "loading");

  // Prefills the quartier from where the pin is, each time it moves (GPS,
  // tap, drag) — the shopper can still correct it. Debounced: pin moves can
  // come in quick succession and Nominatim asks for at most ~1 request per
  // second. A point OSM has no quartier for leaves the field as it was.
  const pinKey = pinLat !== undefined && pinLng !== undefined ? `${pinLat},${pinLng}` : null;
  useEffect(() => {
    if (locationMode !== "gps" || !pinKey || pinLat === undefined || pinLng === undefined) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      reverseGeocode(pinLat, pinLng, lang, controller.signal)
        .then((place) => {
          setPinPlace({ key: pinKey, city: place.city });
          if (place.quartier) setFormState((current) => ({ ...current, gpsQuartier: place.quartier! }));
        })
        .catch(() => {
          if (!controller.signal.aborted) setPinPlace({ key: pinKey, city: null });
        });
    }, 600);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [locationMode, pinKey, pinLat, pinLng, lang]);

  const quartierLookupPending = locationMode === "gps" && pinKey !== null && pinPlace?.key !== pinKey;
  const pinCity = pinPlace && pinPlace.key === pinKey ? pinPlace.city : null;

  function setCoupon(value: string) {
    setCouponState(value);
    // Editing the code after a successful/failed check invalidates whatever
    // that check found — otherwise a stale discount (or a stale error)
    // could stick around next to a code that no longer matches it.
    setCouponStatus("idle");
    setCouponError(null);
    setDiscountAmount(0);
  }

  async function applyCoupon(): Promise<void> {
    const session = getSession();
    const trimmed = coupon.trim();
    if (!session || !trimmed) return;

    setCouponStatus("checking");
    setCouponError(null);

    try {
      const result = await apiValidateCoupon(session.token, trimmed, subtotal);
      setDiscountAmount(result.discount_amount);
      setCouponStatus("applied");
      persistCouponCode(trimmed);
    } catch (err) {
      setDiscountAmount(0);
      setCouponStatus("invalid");
      setCouponError(
        err instanceof ApiValidationError
          ? (Object.values(err.errors)[0]?.[0] ?? err.message)
          : dict.checkout.genericOrderError
      );
    }
  }

  async function placeOrder(options: { replacePending?: boolean } = {}): Promise<Order> {
    const session = getSession();
    if (!session) {
      showToast(dict.checkout.genericOrderError, "error");
      throw new Error("placeOrder called without a session");
    }

    // A missing delivery/payment method here means a step was skipped (see
    // the redirect guards in CheckoutDeliveryStep/CheckoutPaymentStep) —
    // returning silently used to leave the "Envoi..." button stuck forever
    // with no explanation once someone reached this state.
    if (!deliveryMethod || !paymentMethod) {
      showToast(dict.checkout.genericOrderError, "error");
      throw new Error("placeOrder called with an incomplete checkout state");
    }

    const apiPaymentMethod: ApiPaymentMethod = API_PAYMENT_METHOD[paymentMethod];
    // Only when the prompt is pushed straight to the phone (Campay) — with a
    // redirect, the number is entered on the aggregator's own page.
    const paymentPhonePayload =
      paymentMethod === "online" && paymentOptions.mobile_money_flow === "push"
        ? { payment_phone: normalizePhone(paymentPhone) }
        : {};

    try {
      let payload: CheckoutPayload;

      const normalizedPhone = normalizePhone(form.telephone);
      const deliveryNote = form.instructions.trim();

      if (deliveryMethod === "domicile") {
        let place: { address: string; latitude: number; longitude: number };
        if (locationMode === "gps") {
          if (!pin) throw new Error(dict.checkout.invalidNeighborhood);
          const repere = form.repere.trim();
          place = {
            address:
              [form.adresse.trim(), form.gpsQuartier.trim(), pinCity].filter(Boolean).join(", ") +
              (repere ? ` (repère : ${repere})` : ""),
            latitude: pin.lat,
            longitude: pin.lng,
          };
        } else {
          const neighborhood = neighborhoods.find((n) => String(n.id) === form.neighborhoodId);
          const city = cities.find((c) => String(c.id) === form.cityId);
          if (!neighborhood) throw new Error(dict.checkout.invalidNeighborhood);
          place = {
            address: [form.adresse, neighborhood.name, city?.name].filter(Boolean).join(", "),
            latitude: neighborhood.latitude,
            longitude: neighborhood.longitude,
          };
        }

        payload = {
          delivery_method: "livraison",
          shipping_address: place.address,
          shipping_phone: normalizedPhone,
          shipping_latitude: place.latitude,
          shipping_longitude: place.longitude,
          payment_method: apiPaymentMethod,
          ...paymentPhonePayload,
          ...(deliveryNote ? { delivery_note: deliveryNote } : {}),
          ...(coupon.trim() ? { coupon_code: coupon.trim() } : {}),
          ...(options.replacePending ? { replace_pending: true } : {}),
          locale: lang,
        };
      } else {
        if (!warehouse) throw new Error(dict.checkout.noPickupPoint);

        payload = {
          delivery_method: "retrait",
          warehouse_id: warehouse.id,
          shipping_phone: normalizedPhone,
          payment_method: apiPaymentMethod,
          ...paymentPhonePayload,
          ...(deliveryNote ? { delivery_note: deliveryNote } : {}),
          ...(coupon.trim() ? { coupon_code: coupon.trim() } : {}),
          ...(options.replacePending ? { replace_pending: true } : {}),
          locale: lang,
        };
      }

      const order = await apiPlaceOrder(session.token, payload);
      setOrderNumber(order.order_reference);
      setCheckoutUrl(order.payment.checkout_url);
      // A cash order deactivates the cart right away (API.md §6) — a fresh
      // empty one is created lazily on the next add — so the header badge
      // resets to 0 rather than wait for its own refetch. An online order
      // does NOT: the backend keeps the items in the cart until the payment
      // actually clears (PaymentStatusApplier), so they're still there if it
      // fails. Zeroing the badge then made the cart look emptied by an order
      // that was never paid.
      if (apiPaymentMethod === "espèces") notifyCartUpdated(0);
      return order;
    } catch (err) {
      if (err instanceof PendingPaymentConflictError) {
        // Not an error for the shopper: a choice — see PendingPaymentDialog.
        throw err;
      }
      if (err instanceof ApiValidationError) {
        showToast(Object.values(err.errors)[0]?.[0] ?? err.message, "error");
      } else {
        // Not a validation error the backend anticipated (network failure,
        // a bug in the payload above, ...) — worth a console trace since
        // the user-facing message is necessarily generic here.
        console.error("placeOrder failed unexpectedly", err);
        showToast(dict.checkout.genericOrderError, "error");
      }
      throw err;
    }
  }

  function clearOrder() {
    setOrderNumber(null);
    setCheckoutUrl(null);
  }

  const paymentPhone = paymentPhoneInput ?? form.telephone;
  const needsPaymentPhone = paymentMethod === "online" && paymentOptions.mobile_money_flow === "push";
  // A Cameroonian MTN/Orange number, like the backend requires — checked
  // here so a wrong one is fixed before the order takes any stock.
  const paymentPhoneInvalid = needsPaymentPhone && !isValidMomoPhone(paymentPhone);
  const isPaymentReady = Boolean(paymentMethod) && !paymentPhoneInvalid;

  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const total = Math.max(0, subtotal - discountAmount) + (deliveryMethod === "domicile" ? deliveryFee : 0);

  // adresse is deliberately not required here — see CheckoutRequest's own
  // comment on shipping_address: plenty of streets in the delivery area
  // aren't named/numbered, and ville/quartier already carry the delivery-fee
  // calculation. email/whatsapp are optional by design; when filled in,
  // though, a malformed value is worse than an empty one (a bounced
  // confirmation, a WhatsApp number nobody can actually reach), so those
  // still block continuing until fixed.
  const isAddressComplete = Boolean(
    form.nomComplet.trim() &&
      form.telephone.trim() &&
      isValidPhone(form.telephone) &&
      (!form.email.trim() || isValidEmail(form.email))
  );

  const hasDeliveryPlace =
    locationMode === "gps" ? Boolean(pin && form.gpsQuartier.trim()) : Boolean(form.cityId && form.neighborhoodId);
  const isDeliveryReady =
    deliveryMethod === "agence" ||
    (deliveryMethod === "domicile" && hasDeliveryPlace && deliveryStatus !== "outOfZone");

  const value = useMemo<CheckoutContextValue>(
    () => ({
      cartStatus,
      retryLoad: loadCart,
      items,
      subtotal,
      cities,
      neighborhoods,
      warehouse,
      savedAddresses,
      applySavedAddress,
      form,
      setForm,
      isAddressComplete,
      deliveryMethod,
      isDeliveryReady,
      setDeliveryMethod,
      locationMode,
      setLocationMode,
      pin,
      setPin,
      quartierLookupPending,
      deliveryFee,
      deliveryStatus,
      paymentMethod,
      setPaymentMethod,
      paymentOptions,
      paymentPhone,
      setPaymentPhone: setPaymentPhoneInput,
      isPaymentReady,
      paymentPhoneInvalid,
      coupon,
      setCoupon,
      couponStatus,
      couponError,
      discountAmount,
      applyCoupon,
      total,
      orderNumber,
      checkoutUrl,
      placeOrder,
      clearOrder,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      cartStatus,
      items,
      subtotal,
      cities,
      neighborhoods,
      warehouse,
      savedAddresses,
      form,
      isAddressComplete,
      deliveryMethod,
      isDeliveryReady,
      locationMode,
      pin,
      quartierLookupPending,
      // Read by placeOrder (shipping address), not exposed itself.
      pinCity,
      deliveryFee,
      deliveryStatus,
      paymentMethod,
      paymentOptions,
      paymentPhone,
      isPaymentReady,
      paymentPhoneInvalid,
      coupon,
      couponStatus,
      couponError,
      discountAmount,
      total,
      orderNumber,
      checkoutUrl,
    ]
  );

  return <CheckoutContext.Provider value={value}>{children}</CheckoutContext.Provider>;
}

export function useCheckout(): CheckoutContextValue {
  const ctx = useContext(CheckoutContext);
  if (!ctx) {
    throw new Error("useCheckout must be used within a CheckoutProvider");
  }
  return ctx;
}
