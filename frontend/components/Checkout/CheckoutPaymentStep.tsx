"use client";

import { useEffect, useState } from "react";
import { PendingPaymentConflictError } from "@/lib/api";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import { useLocaleRouter } from "@/lib/i18n/useLocaleRouter";
import { formatPrice } from "@/lib/pricing";
import CardIcon from "./CardIcon";
import CheckoutMobileShell from "./CheckoutMobileShell";
import CheckoutRedirectingContent from "./CheckoutRedirectingContent";
import { useCheckout } from "./CheckoutContext";
import PendingPaymentDialog from "./PendingPaymentDialog";
import type { PendingPaymentInfo } from "@/lib/types";
import styles from "./CheckoutPaymentStep.module.css";

export default function CheckoutPaymentStep() {
  const dict = useDictionary();
  const router = useLocaleRouter();
  const {
    isAddressComplete,
    subtotal,
    deliveryMethod,
    isDeliveryReady,
    deliveryFee,
    paymentMethod,
    setPaymentMethod,
    paymentOptions,
    paymentPhone,
    setPaymentPhone,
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
  } = useCheckout();
  const [placing, setPlacing] = useState(false);
  // An earlier payment request of this cart the shopper can still validate:
  // they choose between keeping it and abandoning it for this new order.
  const [pendingConflict, setPendingConflict] = useState<PendingPaymentInfo | null>(null);

  const livraison = deliveryMethod === "domicile" ? deliveryFee : 0;

  // Reaching this step directly (typed URL, or stepping back after already
  // moving on) without the prerequisite steps used to fail silently —
  // placeOrder() just returns early with no message when deliveryMethod
  // isn't set (see CheckoutContext), leaving the "Envoi..." button stuck.
  // Bouncing back to the missing step here means placeOrder() is never even
  // reachable in that state.
  useEffect(() => {
    if (!isAddressComplete) {
      router.replace("/checkout/adresse");
    } else if (!isDeliveryReady) {
      // No method yet, or home delivery without its ville/quartier.
      router.replace("/checkout/livraison");
    }
  }, [isAddressComplete, isDeliveryReady, router]);

  // Runs on every mount: once an order was placed in this checkout (in
  // memory, kept across the mobile step routes), the payment form never
  // renders again (see the early returns below). After a full reload — e.g.
  // back from Enkap — "Commander" again is safe too: the backend hands back
  // the same order while its payment is in progress, and only replaces it
  // once the aggregator confirms it was never paid (CheckoutController).
  useEffect(() => {
    if (orderNumber && !checkoutUrl) {
      // The reference lives in the URL itself — a refresh or a shared link
      // still lands on the right confirmation instead of bouncing back to
      // step 1.
      router.replace(`/checkout/confirmation/${encodeURIComponent(orderNumber)}`);
    }
  }, [orderNumber, checkoutUrl, router]);

  async function handleOrder(replacePending = false) {
    setPlacing(true);
    try {
      await placeOrder({ replacePending });
      setPendingConflict(null);
    } catch (err) {
      if (err instanceof PendingPaymentConflictError) setPendingConflict(err.pending);
      else setPendingConflict(null);
      setPlacing(false);
    }
  }

  // Keep it: back to that order's own screen (waiting for the prompt, or
  // continuing on the payment page).
  function keepPendingPayment() {
    if (!pendingConflict) return;
    router.push(`/checkout/confirmation/${encodeURIComponent(pendingConflict.order_reference)}`);
  }

  if (orderNumber && checkoutUrl) {
    return <CheckoutRedirectingContent checkoutUrl={checkoutUrl} />;
  }

  if (!isAddressComplete || !isDeliveryReady || orderNumber) return null;

  return (
    <CheckoutMobileShell
      step={3}
      continueLabel={placing ? dict.checkout.sendingButton : dict.checkout.orderButton}
      continueDisabled={!isPaymentReady || placing || Boolean(orderNumber)}
      onContinue={() => handleOrder()}
    >
      <PendingPaymentDialog
        pending={pendingConflict}
        busy={placing}
        onKeep={keepPendingPayment}
        onAbandon={() => handleOrder(true)}
      />

      <div className={styles.summaryCard}>
        <div className={styles.summaryRow}>
          <span>{dict.checkout.subtotal}</span>
          <span>{formatPrice(subtotal)}</span>
        </div>
        <div className={styles.summaryRow}>
          <span>{dict.checkout.discount}</span>
          <span>{formatPrice(discountAmount)}</span>
        </div>
        <div className={styles.summaryRow}>
          <span>{dict.checkout.deliveryExpedition}</span>
          <span>{formatPrice(livraison)}</span>
        </div>
        <div className={styles.divider} />
        <div className={`${styles.summaryRow} ${styles.summaryTotalRow}`}>
          <span>{dict.checkout.totalLabel}</span>
          <span>{formatPrice(total)}</span>
        </div>
      </div>

      <div>
        <h1 className={styles.title}>{dict.checkout.paymentMethodTitle}</h1>

        <button
          type="button"
          className={`${styles.paymentCard} ${paymentMethod === "cash" ? styles.paymentCardActive : ""}`}
          onClick={() => setPaymentMethod("cash")}
        >
          <img
            src={paymentMethod === "cash" ? "/icon/checkout/radio-checked.svg" : "/icon/checkout/radio-unchecked.svg"}
            alt=""
            className={styles.radioIcon}
          />
          <span className={styles.paymentLabel}>{dict.checkout.cashPaymentMobile}</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon/checkout/payment-cash.png" alt="" className={styles.paymentIcon} />
        </button>

        <button
          type="button"
          className={`${styles.paymentCard} ${paymentMethod === "online" ? styles.paymentCardActive : ""}`}
          onClick={() => setPaymentMethod("online")}
        >
          <img
            src={paymentMethod === "online" ? "/icon/checkout/radio-checked.svg" : "/icon/checkout/radio-unchecked.svg"}
            alt=""
            className={styles.radioIcon}
          />
          <span className={styles.paymentLabel}>{dict.checkout.onlinePayment}</span>
          <span className={styles.onlineIcons}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon/checkout/payment-orange.png" alt="Orange Money" className={styles.onlineIcon} />
            <span className={styles.onlineOu}>{dict.checkout.or}</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon/checkout/payment-mtn.png" alt="MTN Mobile Money" className={styles.onlineIcon} />
          </span>
        </button>

        {/* Mobile money prompt pushed straight to the phone (Campay): the
            number it goes to is asked here, the shopper never leaves the site. */}
        {paymentMethod === "online" && paymentOptions.mobile_money_flow === "push" && (
          <label className={styles.momoField}>
            <span className={styles.momoLabel}>{dict.checkout.momoNumberLabel}</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={paymentPhone}
              onChange={(e) => setPaymentPhone(e.target.value)}
              placeholder="677 47 22 14"
              className={styles.momoInput}
              aria-invalid={paymentPhoneInvalid && paymentPhone.trim() !== ""}
            />
            <span className={styles.momoHint}>
              {paymentPhoneInvalid && paymentPhone.trim() !== "" ? dict.checkout.invalidMomoNumber : dict.checkout.momoNumberHint}
            </span>
          </label>
        )}

        {paymentOptions.online_methods.includes("carte") && (
          <button
            type="button"
            className={`${styles.paymentCard} ${paymentMethod === "card" ? styles.paymentCardActive : ""}`}
            onClick={() => setPaymentMethod("card")}
          >
            <img
              src={paymentMethod === "card" ? "/icon/checkout/radio-checked.svg" : "/icon/checkout/radio-unchecked.svg"}
              alt=""
              className={styles.radioIcon}
            />
            <span className={styles.paymentLabel}>{dict.checkout.cardPayment}</span>
            <CardIcon className={styles.cardIcon} />
          </button>
        )}
      </div>

      <div>
        <p className={styles.couponLabel}>{dict.cart.couponQuestion}</p>
        <div className={styles.couponRow}>
          <input
            type="text"
            value={coupon}
            onChange={(e) => setCoupon(e.target.value)}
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
        {couponStatus === "applied" && <p className={styles.couponSuccess}>{dict.cart.couponApplied}</p>}
        {couponStatus === "invalid" && couponError && <p className={styles.error}>{couponError}</p>}
      </div>
    </CheckoutMobileShell>
  );
}
