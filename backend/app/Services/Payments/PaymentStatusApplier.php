<?php

namespace App\Services\Payments;

use App\Jobs\SendPushNotificationJob;
use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentIncident;
use App\Services\StaffAlerts;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * What happens once an aggregator reports a payment's status, whichever
 * aggregator it is (Enkap, Campay, ...): the payment row is updated, a newly
 * confirmed payment confirms its order and clears the purchased items from
 * the cart, and the shopper is notified on success and on failure.
 *
 * Extracted unchanged from EnkapPaymentService::refreshStatus so every
 * aggregator goes through the exact same, already battle-tested logic.
 */
class PaymentStatusApplier
{
    /**
     * @param  string  $mapped  the app's own status (en_attente/payé/échoué/remboursé)
     * @param  string  $providerStatus  the aggregator's raw status, kept for reference
     * @param  string|null  $forTransaction  the transaction this status was read
     *                                       for, when known: a status for one the
     *                                       payment no longer points at is stale
     */
    public function apply(Payment $payment, string $mapped, string $providerStatus, ?string $forTransaction = null): string
    {
        // This gets called repeatedly and from several places (webhook
        // redeliveries, the customer's return-page poll, a manual admin
        // recheck) — plausibly at nearly the same instant for the same
        // order. Locking the order row and re-reading its status AFTER
        // acquiring the lock (not the possibly-stale $payment->order
        // already in memory) is what makes the "only on transition" checks
        // below actually hold under real concurrency, not just when called
        // sequentially: a second call that was blocked on this lock sees
        // the first call's already-committed status and correctly skips
        // re-notifying/re-clearing the cart.
        // Push notifications are dispatched to a Redis-backed queue, which
        // must stay outside the transaction below: if dispatch() throws
        // (queue connection hiccup, Redis blip) while still inside
        // DB::transaction(), the whole transaction rolls back — silently
        // undoing the payment_status write even though the aggregator already
        // confirmed the payment. Collected here and sent only after the
        // transaction has actually committed.
        $pendingPushNotifications = [];

        DB::transaction(function () use ($payment, $mapped, $providerStatus, $forTransaction, &$pendingPushNotifications) {
            $order = Order::query()->lockForUpdate()->findOrFail($payment->order_id);
            // Re-read under lock, never trusted from memory: a webhook and the
            // shopper's polling can both have loaded the payment before
            // either applied anything — both then saw "en attente" as the
            // previous status, and the shopper was notified twice.
            $fresh = Payment::query()->lockForUpdate()->findOrFail($payment->id);
            $previousStatus = $fresh->payment_status;

            // A retry started a newer transaction while this status was being
            // read for an older one (the shopper's polling racing their own
            // "Renvoyer"): it says nothing about the payment any more, and
            // would mark "failed" a payment whose new prompt is on the phone.
            // Money received is the exception — reconcile() points the
            // payment at the paid transaction before applying it.
            if ($forTransaction !== null && $mapped !== 'payé' && $fresh->transaction_reference !== $forTransaction) {
                $payment->setRawAttributes($fresh->getAttributes(), true);

                return;
            }

            $payment->setRawAttributes($fresh->getAttributes(), true);

            // A cancelled order (e.g. replaced by a new one from the same
            // cart, see CheckoutController) keeps its payment as it is — a
            // late "still pending" must not bring it back. Money that still
            // arrives for it is recorded, never silently dropped, and flagged
            // so it gets refunded or the order reinstated by hand.
            if ($order->status === 'annulée') {
                if ($mapped === 'payé' && $previousStatus !== 'payé') {
                    $payment->update([
                        'payment_status' => 'payé',
                        'provider_status' => $providerStatus,
                    ]);

                    // Listed in the admin until refunded — see PaymentIncident.
                    PaymentIncident::record($payment, PaymentIncident::PAID_CANCELLED_ORDER, [
                        'order_reference' => $order->order_reference,
                        'provider' => $payment->provider,
                        'transaction_reference' => $payment->transaction_reference,
                    ]);
                }

                return;
            }

            $payment->update([
                'payment_status' => $mapped,
                'provider_status' => $providerStatus,
            ]);

            if ($mapped === 'payé' && $order->status === 'en_attente') {
                $order->update(['status' => 'confirmée']);
                $this->clearPurchasedCartItems($order);

                // Now an order to prepare for the admin team (sent once
                // this transaction commits — see StaffAlerts).
                StaffAlerts::orderToPrepare($order);

                if ($order->user && ! $order->user->trashed()) {
                    $title = 'Commande '.$order->order_reference;
                    $body = 'Votre paiement a été confirmé — votre commande est en cours de préparation.';

                    $order->user->userNotifications()->create([
                        'title' => $title,
                        'body' => $body,
                        'type' => 'order_status',
                    ]);
                    $pendingPushNotifications[] = [$order->user->id, $title, $body, [
                        'order_id' => $order->id,
                        'status' => 'confirmée',
                    ]];
                }
            }

            // Only on the transition into "échoué", not every re-check —
            // an already-failed payment re-checked later shouldn't notify
            // the shopper a second time.
            if ($mapped === 'échoué' && $previousStatus !== 'échoué' && $order->user && ! $order->user->trashed()) {
                $title = 'Paiement échoué';
                $body = "Le paiement de votre commande {$order->order_reference} n'a pas abouti. Vous pouvez réessayer depuis votre espace commandes.";

                $order->user->userNotifications()->create([
                    'title' => $title,
                    'body' => $body,
                    'type' => 'payment_failed',
                ]);
                $pendingPushNotifications[] = [$order->user->id, $title, $body, []];
            }
        });

        foreach ($pendingPushNotifications as [$userId, $title, $body, $data]) {
            try {
                SendPushNotificationJob::dispatch($userId, $title, $body, $data);
            } catch (\Throwable $e) {
                Log::error(($payment->provider ?? 'payment').'_push_notification_dispatch_failed', [
                    'user_id' => $userId,
                    'message' => $e->getMessage(),
                ]);
            }
        }

        return $payment->payment_status;
    }

    // Online orders leave the cart untouched at checkout (see
    // CheckoutController::store()) precisely so this can run once the
    // payment actually clears, instead of at order-creation time. Matches
    // by product/variant rather than clearing the whole cart, so anything
    // the shopper added to it *while* the payment was pending is left alone.
    private function clearPurchasedCartItems(Order $order): void
    {
        if (! $order->user) {
            return;
        }

        $cart = $order->user->carts()->where('is_active', true)->first();

        if (! $cart) {
            return;
        }

        foreach ($order->items as $item) {
            $cart->items()
                ->where('product_id', $item->product_id)
                ->where('product_variant_id', $item->product_variant_id)
                ->delete();
        }
    }
}
