"use client";

import Image from "next/image";
import { useState } from "react";
import { ApiValidationError, removeCartItem, updateCartItem, validateCoupon } from "@/lib/api";
import { WhatsAppIcon, WHATSAPP_NUMBER } from "@/components/WhatsAppButton/WhatsAppButton";
import { notifyCartUpdated } from "@/lib/cartEvents";
import { persistCouponCode, readPersistedCouponCode } from "@/lib/coupon";
import { hydrateGuestCart, removeGuestCartItem, updateGuestCartItemQuantity } from "@/lib/guestCart";
import { useDictionary, useLang } from "@/lib/i18n/I18nProvider";
import { localizedName } from "@/lib/localize";
import LocaleLink from "@/lib/i18n/LocaleLink";
import { formatPrice } from "@/lib/pricing";
import { showToast } from "@/lib/toast";
import type { CartItemLine } from "@/lib/types";
import styles from "./CartItems.module.css";

const PLACEHOLDER_IMAGE = "/images/placeholder-product.svg";

interface CartItemsProps {
  initialItems: CartItemLine[];
  initialTotal: number;
  /** null for a guest — their cart lives in lib/guestCart.ts (localStorage)
   *  instead of the server, since cart routes require auth. Coupons stay
   *  account-only (disabled below) since /coupons/validate does too. */
  token: string | null;
}

export default function CartItems({ initialItems, initialTotal, token }: CartItemsProps) {
  const dict = useDictionary();
  const lang = useLang();
  const [items, setItems] = useState(initialItems);
  const [subtotal, setSubtotal] = useState(initialTotal);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  // next/image needs a stable src per <Image> — state instead of the old
  // <img onError> DOM-mutation pattern, keyed by cart line id.
  const [failedImageIds, setFailedImageIds] = useState<Set<number>>(new Set());
  const [couponOpen, setCouponOpen] = useState(true);
  const [coupon, setCoupon] = useState(readPersistedCouponCode);
  const [couponStatus, setCouponStatus] = useState<"idle" | "checking" | "applied" | "invalid">("idle");
  const [couponError, setCouponError] = useState<string | null>(null);
  const [discountAmount, setDiscountAmount] = useState(0);

  function handleCouponChange(value: string) {
    setCoupon(value);
    setCouponStatus("idle");
    setCouponError(null);
    setDiscountAmount(0);
  }

  async function applyCoupon() {
    const trimmed = coupon.trim();
    if (!trimmed || !token) return;

    setCouponStatus("checking");
    setCouponError(null);

    try {
      const result = await validateCoupon(token, trimmed, subtotal);
      setDiscountAmount(result.discount_amount);
      setCouponStatus("applied");
      // Carries the code over to checkout, which has no other way to know
      // about it (cart and checkout don't otherwise share state) — see
      // lib/coupon.ts.
      persistCouponCode(trimmed);
    } catch (err) {
      setDiscountAmount(0);
      setCouponStatus("invalid");
      setCouponError(
        err instanceof ApiValidationError ? (Object.values(err.errors)[0]?.[0] ?? err.message) : dict.cart.genericError
      );
    }
  }

  async function updateQuantity(item: CartItemLine, delta: number) {
    const quantity = Math.max(1, item.quantity + delta);
    if (quantity === item.quantity) return;

    setPendingId(item.id);
    try {
      if (token) {
        const cart = await updateCartItem(token, item.id, quantity);
        setItems(cart.items);
        setSubtotal(cart.total);
        notifyCartUpdated(cart.items.length);
      } else {
        updateGuestCartItemQuantity(item.product.id, item.variant?.id ?? null, quantity);
        const cart = await hydrateGuestCart();
        setItems(cart.items);
        setSubtotal(cart.total);
      }
    } catch (err) {
      showToast(
        err instanceof ApiValidationError
          ? (Object.values(err.errors)[0]?.[0] ?? err.message)
          : dict.cart.genericError,
        "error"
      );
    } finally {
      setPendingId(null);
    }
  }

  async function removeItem(item: CartItemLine) {
    setPendingId(item.id);
    try {
      if (token) {
        await removeCartItem(token, item.id);
        const remaining = items.filter((i) => i.id !== item.id);
        setItems(remaining);
        setSubtotal(remaining.reduce((sum, i) => sum + i.line_total, 0));
        notifyCartUpdated(remaining.length);
      } else {
        removeGuestCartItem(item.product.id, item.variant?.id ?? null);
        const cart = await hydrateGuestCart();
        setItems(cart.items);
        setSubtotal(cart.total);
      }
    } catch {
      showToast(dict.cart.removeError, "error");
    } finally {
      setPendingId(null);
      setConfirmingDeleteId(null);
    }
  }

  // Delivery isn't knowable here — it depends on an address/pickup choice
  // that only exists from the checkout flow onward (see
  // CheckoutContext.setDeliveryMethod). Showing a hard "0 FCFA" here used to
  // imply free delivery; this total is the subtotal (minus any applied
  // coupon) only, on purpose.
  const total = Math.max(0, subtotal - discountAmount);

  if (items.length === 0) {
    return (
      <div className={styles.empty}>
        <p>{dict.cart.empty}</p>
      </div>
    );
  }

  // Same idea as ProductDetail's own "order via WhatsApp" button, but for
  // the whole cart at once — one line per item (with its variant, if any)
  // plus the same total shown above, so the shop owner sees exactly what's
  // being ordered without the shopper retyping it.
  const whatsappOrderUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
    dict.cart.whatsappCartMessage(
      items
        .map(
          (item) =>
            `- ${item.quantity} x ${localizedName(item.product, lang)}${
              item.variant?.display_name ? ` (${item.variant.display_name})` : ""
            } : ${formatPrice(item.line_total)}`
        )
        .join("\n"),
      formatPrice(total)
    )
  )}`;

  return (
    <div className={styles.layout}>
      <div className={styles.list}>
        {items.map((item) => {
          const image = item.product.images.find((img) => img.is_primary) ?? item.product.images[0];
          const isPending = pendingId === item.id;
          const isConfirmingDelete = confirmingDeleteId === item.id;
          const availableStock = item.variant?.stock_quantity ?? item.product.stock_quantity;
          const isOutOfStock = typeof availableStock === "number" && availableStock <= 0;
          const isLowStock = typeof availableStock === "number" && availableStock > 0 && availableStock <= 5;
          const atStockCap = typeof availableStock === "number" && item.quantity >= availableStock;

          return (
            <div key={item.id} className={styles.card}>
              <div className={styles.imageWrapper}>
                <Image
                  src={failedImageIds.has(item.id) ? PLACEHOLDER_IMAGE : (image?.image_url ?? PLACEHOLDER_IMAGE)}
                  alt={localizedName(item.product, lang)}
                  className={styles.image}
                  fill
                  sizes="110px"
                  onError={() => setFailedImageIds((prev) => new Set(prev).add(item.id))}
                />
              </div>

              <div className={styles.info}>
                <div className={styles.topRow}>
                  <p className={styles.name}>{localizedName(item.product, lang)}</p>
                  <p className={styles.unitPrice}>
                    {item.quantity} x {formatPrice(item.unit_price)}
                  </p>
                </div>

                {isOutOfStock && <p className={styles.stockWarning}>{dict.cart.outOfStock}</p>}
                {!isOutOfStock && isLowStock && (
                  <p className={styles.stockNote}>{dict.cart.lowStockRemaining(availableStock)}</p>
                )}

                <div className={styles.priceRow}>
                  <p className={styles.price}>{formatPrice(item.line_total)}</p>

                  {isConfirmingDelete ? (
                    <div className={styles.confirmRow}>
                      <span className={styles.confirmText}>{dict.cart.confirmDelete}</span>
                      <button
                        type="button"
                        className={styles.confirmYes}
                        disabled={isPending}
                        onClick={() => removeItem(item)}
                      >
                        {dict.cart.confirmDeleteYes}
                      </button>
                      <button
                        type="button"
                        className={styles.confirmCancel}
                        onClick={() => setConfirmingDeleteId(null)}
                      >
                        {dict.cart.cancel}
                      </button>
                    </div>
                  ) : (
                    <div className={styles.bottomRow}>
                      <button
                        type="button"
                        className={styles.deleteButton}
                        aria-label={dict.cart.delete}
                        disabled={isPending}
                        onClick={() => setConfirmingDeleteId(item.id)}
                      >
                        <img src="/icon/cart/delete.svg" alt="" className={styles.deleteIconMobile} />
                        <img src="/icon/cart/delete-red.svg" alt="" className={styles.deleteIconDesktop} />
                        <span className={styles.deleteLabel}>{dict.cart.delete}</span>
                      </button>

                      <div className={styles.quantity}>
                        <button
                          type="button"
                          className={styles.quantityButtonMinus}
                          aria-label={dict.cart.decreaseQty}
                          disabled={isPending}
                          onClick={() => updateQuantity(item, -1)}
                        >
                          <img src="/icon/cart/remove.svg" alt="" className={styles.quantityIconMobile} />
                          <img src="/icon/cart/remove-white.svg" alt="" className={styles.quantityIconDesktop} />
                        </button>
                        <span className={styles.quantityValue}>{item.quantity}</span>
                        <button
                          type="button"
                          className={styles.quantityButtonPlus}
                          aria-label={dict.cart.increaseQty}
                          disabled={isPending || atStockCap}
                          onClick={() => updateQuantity(item, 1)}
                        >
                          <img src="/icon/cart/add.svg" alt="" className={styles.quantityIconMobile} />
                          <img src="/icon/cart/add-white.svg" alt="" className={styles.quantityIconDesktop} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Mobile — fixed Total + checkout bar (Figma node 554:267) */}
      <div className={styles.mobileTotalBar}>
        <div className={styles.mobileTotalRow}>
          <span className={styles.mobileTotalLabel}>{dict.cart.mobileTotalLabel}</span>
          <span className={styles.mobileTotalValue}>{formatPrice(total)}</span>
        </div>
        <LocaleLink href="/checkout/adresse" className={styles.mobileCheckoutButton}>
          {dict.cart.checkoutButton}
          <img src="/icon/cart/arrow-right.svg" alt="" className={styles.mobileCheckoutArrow} />
        </LocaleLink>
        <a href={whatsappOrderUrl} target="_blank" rel="noopener noreferrer" className={styles.whatsappCheckoutButton}>
          <WhatsAppIcon className={styles.whatsappCheckoutIcon} />
          {dict.cart.orderViaWhatsapp}
        </a>
      </div>

      {/* Desktop — order summary sidebar (Figma node 1668:2283) */}
      <aside className={styles.summary}>
        <p className={styles.summaryHeaderLabel}>{dict.cart.summaryTotal}:</p>
        <p className={styles.summaryHeaderValue}>{formatPrice(total)}</p>

        <div className={styles.summaryRow}>
          <span className={styles.summaryRowLabel}>{dict.cart.subtotalLabel}</span>
          <span className={styles.summaryRowValue}>{formatPrice(subtotal)}</span>
        </div>
        {discountAmount > 0 && (
          <div className={styles.summaryRow}>
            <span className={styles.summaryRowLabel}>{dict.cart.discountLabel}</span>
            <span className={styles.summaryRowValue}>-{formatPrice(discountAmount)}</span>
          </div>
        )}
        <div className={styles.summaryRow}>
          <span className={styles.summaryRowLabel}>{dict.cart.deliveryLabel}</span>
          <span className={styles.summaryRowValue}>{dict.cart.deliveryEstimatedNote}</span>
        </div>
        <div className={styles.summaryDivider} />
        <div className={styles.summaryRow}>
          <span className={styles.summaryRowLabel}>{dict.cart.summaryTotal}</span>
          <span className={styles.summaryRowValue}>{formatPrice(total)}</span>
        </div>

        {/* /coupons/validate requires an account like every other cart
            route — a guest has nothing to apply this against yet. */}
        {token && (
          <div className={styles.couponSection}>
            <button
              type="button"
              className={styles.couponToggle}
              onClick={() => setCouponOpen((v) => !v)}
              aria-expanded={couponOpen}
            >
              <span>{dict.cart.couponQuestion}</span>
              <img
                src="/icon/cart/coupon-chevron.svg"
                alt=""
                className={`${styles.couponChevron} ${couponOpen ? styles.couponChevronOpen : ""}`}
              />
            </button>

            {couponOpen && (
              <div className={styles.couponForm}>
                <input
                  type="text"
                  value={coupon}
                  onChange={(e) => handleCouponChange(e.target.value)}
                  placeholder={dict.cart.couponPlaceholder}
                  className={styles.couponInput}
                />
                <button
                  type="button"
                  className={styles.couponApply}
                  onClick={applyCoupon}
                  disabled={!coupon.trim() || couponStatus === "checking"}
                >
                  {couponStatus === "checking" ? dict.cart.couponChecking : dict.cart.applyCoupon}
                  <img src="/icon/cart/coupon-check.svg" alt="" className={styles.couponApplyIcon} />
                </button>
              </div>
            )}
            {couponStatus === "applied" && <p className={styles.couponSuccess}>{dict.cart.couponApplied}</p>}
            {couponStatus === "invalid" && couponError && <p className={styles.error}>{couponError}</p>}
          </div>
        )}

        <LocaleLink href="/checkout" className={styles.checkoutButton}>
          {dict.cart.placeOrder}
        </LocaleLink>
        <a href={whatsappOrderUrl} target="_blank" rel="noopener noreferrer" className={styles.whatsappCheckoutButton}>
          <WhatsAppIcon className={styles.whatsappCheckoutIcon} />
          {dict.cart.orderViaWhatsapp}
        </a>
      </aside>
    </div>
  );
}
