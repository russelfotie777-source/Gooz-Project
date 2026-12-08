"use client";

import { useState } from "react";
import { refreshOrderPayment } from "./api";
import { checkoutOutcome } from "./checkoutOutcome";
import { getSession } from "./auth";
import { useLocaleRouter } from "./i18n/useLocaleRouter";
import type { Order } from "./types";

// An online (mobile money / card) order can be retried as long as it hasn't
// actually succeeded (or been refunded/cancelled) — covers both "échoué" and
// an order stuck "en_attente" because starting the payment itself failed
// during checkout (see CheckoutController::store's comment on that).
// Same rule as the checkout screens (checkoutOutcome), so a "Payer" button
// and a success screen can never disagree about one order.
export function canRetryPayment(order: Order): boolean {
  const outcome = checkoutOutcome(order);
  return (
    (order.payment.payment_method === "mobile_money" || order.payment.payment_method === "carte") &&
    (outcome === "pending" || outcome === "failed")
  );
}

// Shared by OrderHistoryPage (mobile), OrderHistoryDesktop and the checkout
// screens: restarts the payment of an order that never went through
// (PaymentController::refresh with force, which always starts a brand new
// payment with the aggregator currently active). Then either sends the
// shopper to the aggregator's payment page, or — for a mobile money prompt
// pushed straight to their phone (Campay) — to the confirmation screen,
// which waits for them to confirm it.
export function usePaymentRetry() {
  const router = useLocaleRouter();
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [retryErrorId, setRetryErrorId] = useState<number | null>(null);

  async function retry(order: Order) {
    const session = getSession();
    if (!session) {
      router.push("/connexion");
      return;
    }

    // A prompt still on the shopper's phone: a new one to the same number
    // would be refused until it can no longer be validated. Their screen
    // shows it and counts down instead.
    const retryAt = order.payment.retry_available_at ? new Date(order.payment.retry_available_at).getTime() : null;
    if (order.payment.flow === "push" && retryAt !== null && Date.now() < retryAt) {
      router.push(`/checkout/confirmation/${encodeURIComponent(order.order_reference)}`);
      return;
    }

    setRetryErrorId(null);
    setRetryingId(order.id);
    try {
      const result = await refreshOrderPayment(session.token, order.order_reference, true);
      if (result.payment.checkout_url) {
        window.location.href = result.payment.checkout_url;
        return;
      }
      if (result.payment.flow === "push") {
        router.push(`/checkout/confirmation/${encodeURIComponent(result.order_reference)}`);
        return;
      }
      setRetryErrorId(order.id);
    } catch {
      setRetryErrorId(order.id);
    } finally {
      setRetryingId(null);
    }
  }

  return { retry, retryingId, retryErrorId };
}
