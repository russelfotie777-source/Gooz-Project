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
  PendingPaymentConflictError,
  placeOrder as apiPlaceOrder,
  validateCoupon as apiValidateCoupon,
} from "@/lib/api";
import { getSession } from "@/lib/auth";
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

const EMPTY_FORM: CheckoutFormData = {
  nomComplet: "",
  telephone: "",
  whatsapp: "",
  email: "",
  adresse: "",
  instructions: "",
  cityId: "",
  neighborhoodId: "",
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
  /** A delivery method is chosen and, for home delivery, a ville and quartier
   *  too (they price the delivery and make up the shipping address). Pickup
   *  needs neither. */
  isDeliveryReady: boolean;
  setDeliveryMethod: (method: DeliveryMethod) => void;
  deliveryFee: number;
  deliveryStatus: "idle" | "loading" | "error";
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
// quartier's own stored lat/lng (already fetched for the delivery-fee
// preview) doubles as `shipping_latitude`/`shipping_longitude` since there's
// no map-pin/geolocation picker in this UI.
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
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [deliveryStatus, setDeliveryStatus] = useState<"idle" | "loading" | "error">("idle");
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

  // The fee follows the quartier: it's now picked at the delivery step, after
  // "Livraison à domicile" is chosen (it used to be known before, from step
  // 1), and can change while that method stays selected. Pickup is free.
  // `cancelled` drops the answer for a quartier the shopper has since
  // changed, so a slow earlier response can't overwrite the current fee.
  useEffect(() => {
    if (deliveryMethod !== "domicile" || !form.neighborhoodId) {
      setDeliveryFee(0);
      setDeliveryStatus("idle");
      return;
    }

    let cancelled = false;
    setDeliveryStatus("loading");
    getDeliveryEstimate(Number(form.neighborhoodId))
      .then((estimate) => {
        if (cancelled) return;
        setDeliveryFee(estimate.delivery_fee);
        setDeliveryStatus("idle");
      })
      .catch(() => {
        if (cancelled) return;
        setDeliveryFee(0);
        setDeliveryStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [deliveryMethod, form.neighborhoodId]);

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
        const neighborhood = neighborhoods.find((n) => String(n.id) === form.neighborhoodId);
        const city = cities.find((c) => String(c.id) === form.cityId);
        if (!neighborhood) throw new Error(dict.checkout.invalidNeighborhood);

        payload = {
          delivery_method: "livraison",
          shipping_address: [form.adresse, neighborhood.name, city?.name].filter(Boolean).join(", "),
          shipping_phone: normalizedPhone,
          shipping_latitude: neighborhood.latitude,
          shipping_longitude: neighborhood.longitude,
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

  const isDeliveryReady =
    deliveryMethod === "agence" || (deliveryMethod === "domicile" && Boolean(form.cityId && form.neighborhoodId));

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
