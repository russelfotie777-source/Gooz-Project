"use client";

import { useEffect, useState } from "react";
import { ApiValidationError, getOrderByReference } from "@/lib/api";
import { getSession } from "@/lib/auth";
import { useDictionary } from "@/lib/i18n/I18nProvider";
import LocaleLink from "@/lib/i18n/LocaleLink";
import { useLocaleRouter } from "@/lib/i18n/useLocaleRouter";
import type { Order } from "@/lib/types";
import { checkoutOutcome } from "@/lib/checkoutOutcome";
import { usePaymentRetry } from "@/lib/usePaymentRetry";
import { useCheckout } from "./CheckoutContext";
import CheckoutSuccessContent from "./CheckoutSuccessContent";
import MobileMoneyPushStatus from "./MobileMoneyPushStatus";
import styles from "./CheckoutConfirmationStep.module.css";

interface CheckoutConfirmationVerifiedProps {
  reference: string;
}

// The reference comes from the URL, which anyone can type/share/edit — this
// verifies it's a real order that actually belongs to the signed-in shopper
// (GET /orders/reference/{ref} 403s otherwise) before showing a "your order
// is confirmed" screen, rather than trusting the URL segment on its own.
export default function CheckoutConfirmationVerified({ reference }: CheckoutConfirmationVerifiedProps) {
  const dict = useDictionary();
  const router = useLocaleRouter();
  const [status, setStatus] = useState<"checking" | "ready" | "notFound" | "error">("checking");
  const [order, setOrder] = useState<Order | null>(null);
  const { retry, retryingId, retryErrorId } = usePaymentRetry();
  const { clearOrder } = useCheckout();

  function check() {
    const session = getSession();
    if (!session) {
      router.replace("/connexion");
      return;
    }

    setStatus("checking");
    getOrderByReference(session.token, reference)
      .then((result) => {
        setOrder(result);
        setStatus("ready");
      })
      .catch((err) => {
        // 403/404: the reference is real but not this shopper's, or doesn't
        // exist at all — a genuinely wrong/tampered URL, not worth retrying.
        // Anything else (401, 5xx, offline) is a technical hiccup: a real
        // 401 already gets its own global "session expired" toast + cleared
        // session from authedFetch, so this just needs a retry-able state.
        const notFound = err instanceof ApiValidationError && (err.status === 403 || err.status === 404);
        setStatus(notFound ? "notFound" : "error");
      });
  }

  // router isn't a dependency on purpose: useLocaleRouter() returns a fresh
  // wrapper object every render, but it only wraps next/navigation's stable
  // router plus the current locale — and this route is app/[lang]/..., so a
  // locale change remounts this component rather than leaving a stale
  // closure in place.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(check, [reference]);

  if (status === "checking") {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>{dict.checkout.confirmationVerify.checkingTitle}</h1>
        <p className={styles.subtitle}>{dict.checkout.confirmationVerify.checkingSubtitle}</p>
      </div>
    );
  }

  if (status === "notFound") {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>{dict.checkout.confirmationVerify.notFoundTitle}</h1>
        <p className={styles.subtitle}>{dict.checkout.confirmationVerify.notFoundSubtitle}</p>
        <LocaleLink href="/commandes" className={styles.homeButton}>
          {dict.checkout.paymentReturn.viewOrder}
        </LocaleLink>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>{dict.checkout.confirmationVerify.loadErrorTitle}</h1>
        <p className={styles.subtitle}>{dict.checkout.confirmationVerify.loadErrorSubtitle}</p>
        <button type="button" className={styles.homeButton} onClick={check}>
          {dict.checkout.paymentReturn.retryCheck}
        </button>
      </div>
    );
  }

  // status === "ready" from here: what to show is decided by
  // checkoutOutcome() — the success screen only for an order that really
  // succeeded, never by elimination (a cancelled order used to land on
  // "Bravooo !!!" because it simply matched none of the other cases).
  if (!order) return null;
  const outcome = checkoutOutcome(order);

  if (outcome === "success") {
    return <CheckoutSuccessContent orderNumber={reference} />;
  }

  if (outcome === "cancelled") {
    // The items are still in the cart (an unpaid order never empties it):
    // forget this order and go back to it, ready to order again.
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>{dict.checkout.confirmationVerify.cancelledTitle}</h1>
        <p className={styles.subtitle}>
          {order.payment.payment_status === "payé" || order.payment.payment_status === "remboursé"
            ? dict.checkout.confirmationVerify.cancelledPaidSubtitle
            : dict.checkout.confirmationVerify.cancelledSubtitle}
        </p>
        <button
          type="button"
          className={styles.homeButton}
          onClick={() => {
            clearOrder();
            router.replace("/cart");
          }}
        >
          {dict.checkout.confirmationVerify.backToCart}
        </button>
        <LocaleLink href="/commandes" className={styles.homeButton}>
          {dict.checkout.paymentReturn.viewOrder}
        </LocaleLink>
      </div>
    );
  }

  // "pending" / "failed" from here — an online order not paid (yet).
  // Campay mobile money: the payment request was pushed to the shopper's
  // phone — wait here for them to confirm it (no redirect involved).
  if (order.payment.flow === "push") {
    return <MobileMoneyPushStatus order={order} onOrderChange={setOrder} />;
  }

  // Never redirect straight to order.payment.checkout_url here: it's
  // whatever Enkap returned when this transaction was first created,
  // which can go stale on Enkap's own hosted payment page well before the
  // transaction itself is marked "échoué" on our side — reusing it 401s
  // on Enkap, not us. retry() (force=true) always asks the backend for a
  // brand new session before redirecting, whether this one is "échoué" or
  // just abandoned mid-"en_attente".
  const failed = outcome === "failed";
  // Starting the payment itself failed at checkout: say why (the backend
  // only ever sends a message written for the shopper), rather than
  // "you're being redirected" when nothing was started.
  const notStarted = !failed && !order.payment.transaction_reference && Boolean(order.payment.initiation_error);
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        {failed
          ? dict.checkout.paymentReturn.failedTitle
          : notStarted
            ? dict.checkout.push.notStartedTitle
            : dict.checkout.redirecting.title}
      </h1>
      <p className={styles.subtitle}>
        {failed
          ? dict.checkout.paymentReturn.failedSubtitle
          : notStarted
            ? order.payment.initiation_error
            : dict.checkout.redirecting.subtitle}
      </p>
      <button
        type="button"
        className={styles.homeButton}
        disabled={retryingId === order.id}
        onClick={() => retry(order)}
      >
        {retryingId === order.id
          ? dict.orders.payNowLoading
          : failed || notStarted
            ? dict.checkout.paymentReturn.retryPayment
            : dict.checkout.redirecting.continueButton}
      </button>
      {retryErrorId === order.id && <p className={styles.contact}>{dict.checkout.paymentReturn.retryPaymentError}</p>}
    </div>
  );
}
