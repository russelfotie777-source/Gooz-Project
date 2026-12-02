import type { Order } from "./types";

export type CheckoutOutcome = "success" | "pending" | "failed" | "cancelled";

/**
 * The one place that decides what an order looks like to the shopper at the
 * end of a checkout — shared by every screen that can say "Bravooo !!!"
 * (CheckoutConfirmationVerified, PaymentReturnPage).
 *
 * Success is a positive condition, never "whatever is left once the other
 * cases are ruled out": a cancelled order used to fall through to the success
 * screen that way. Any status not explicitly listed as a success here is not
 * one.
 */
export function checkoutOutcome(order: Order): CheckoutOutcome {
  // Cancelled wins over everything — even money that arrived late for it
  // (the backend records that payment but keeps the order cancelled).
  if (order.status === "annulée" || order.payment.payment_status === "remboursé") return "cancelled";

  if (order.payment.payment_status === "payé") return "success";

  const isOnline = order.payment.payment_method === "mobile_money" || order.payment.payment_method === "carte";

  // Cash: paid on delivery/pickup — the order being placed IS the success.
  if (!isOnline) return "success";

  return order.payment.payment_status === "échoué" ? "failed" : "pending";
}
