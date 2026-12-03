<?php

namespace App\Services\Orders;

use App\Models\Coupon;
use App\Models\InventoryLedger;
use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentIncident;
use App\Models\Stock;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * The one way an order gets cancelled — from the admin, or by the checkout
 * replacing an abandoned order (CheckoutController) — so every cancellation
 * leaves the data in the same consistent state:
 *
 *  - the order is marked "annulée";
 *  - the stock it took goes back to its warehouse (one "order_cancelled"
 *    ledger entry per movement), unless it had already left the warehouse
 *    (expédiée/livrée: those items come back, if ever, through a stock
 *    adjustment when they're physically returned);
 *  - its coupon use is released;
 *  - a payment that never went through is marked failed. A payment already
 *    collected stays "payé" — refunds are done by hand — and is flagged.
 *
 * Money that still arrives later for a cancelled order is recorded and
 * flagged, never silently dropped (PaymentStatusApplier).
 */
class OrderCancellation
{
    /** Statuses in which the order's items are still in the warehouse. */
    private const STOCK_STILL_IN_WAREHOUSE = ['en_attente', 'confirmée', 'en_préparation'];

    /**
     * @param  string  $reason  kept on the stock ledger entries
     * @param  string  $paymentProviderStatus  recorded on an unpaid payment (e.g. ABANDONED, CANCELLED)
     * @return bool false when the order was already cancelled (nothing done)
     */
    public function cancel(Order $order, ?int $actorId, string $reason, string $paymentProviderStatus): bool
    {
        return DB::transaction(function () use ($order, $actorId, $reason, $paymentProviderStatus) {
            // Re-read under lock: two cancellations (two admins, an admin and
            // the checkout) can't both give the stock back.
            $locked = Order::query()->lockForUpdate()->findOrFail($order->id);

            if ($locked->status === 'annulée') {
                return false;
            }

            $previousStatus = $locked->status;
            $locked->update(['status' => 'annulée']);
            $order->setRawAttributes($locked->getAttributes(), true);

            if (in_array($previousStatus, self::STOCK_STILL_IN_WAREHOUSE, true)) {
                $this->restock($locked, $actorId, $reason);
            }

            if ($locked->coupon_id) {
                Coupon::query()->whereKey($locked->coupon_id)->where('used_count', '>', 0)->decrement('used_count');
            }

            $payment = Payment::query()->lockForUpdate()->where('order_id', $locked->id)->first();

            if ($payment && $payment->payment_status === 'en_attente') {
                $payment->update(['payment_status' => 'échoué', 'provider_status' => $paymentProviderStatus]);
            } elseif ($payment && $payment->payment_status === 'payé') {
                // Listed in the admin until refunded — see PaymentIncident.
                PaymentIncident::record($payment, PaymentIncident::CANCELLED_PAID_ORDER, [
                    'order_reference' => $locked->order_reference,
                    'previous_status' => $previousStatus,
                    'reason' => $reason,
                ]);
            }

            Log::info('order_cancelled', [
                'order_id' => $locked->id,
                'order_reference' => $locked->order_reference,
                'previous_status' => $previousStatus,
                'actor_id' => $actorId,
                'reason' => $reason,
            ]);

            return true;
        });
    }

    /**
     * Cancels an online order only if it is still waiting for its payment —
     * re-checked under row locks, since a webhook may have confirmed it
     * since the caller last looked. Callers (the checkout replacing an
     * order, the expiry of unpaid orders) must first have had the
     * aggregator confirm no money arrived (PaymentGatewayManager::confirmUnpaid()).
     *
     * @return bool true when the order was cancelled
     */
    public function cancelIfUnpaid(Order $order, ?int $actorId, string $reason, string $paymentProviderStatus): bool
    {
        return DB::transaction(function () use ($order, $actorId, $reason, $paymentProviderStatus) {
            $locked = Order::query()->lockForUpdate()->findOrFail($order->id);
            $payment = Payment::query()->lockForUpdate()->where('order_id', $locked->id)->first();

            if ($locked->status !== 'en_attente'
                || ! $payment
                || ! in_array($payment->payment_status, ['en_attente', 'échoué'], true)) {
                return false;
            }

            return $this->cancel($order, $actorId, $reason, $paymentProviderStatus);
        });
    }

    private function restock(Order $order, ?int $actorId, string $reason): void
    {
        // Defensive: never give the same stock back twice.
        $alreadyReturned = InventoryLedger::query()
            ->where('movement_type', 'order_cancelled')
            ->where('reference_type', Order::class)
            ->where('reference_id', $order->id)
            ->exists();

        if ($alreadyReturned) {
            return;
        }

        $taken = InventoryLedger::query()
            ->where('movement_type', 'order')
            ->where('reference_type', Order::class)
            ->where('reference_id', $order->id)
            ->get();

        foreach ($taken as $entry) {
            $stock = Stock::query()
                ->where('warehouse_id', $entry->warehouse_id)
                ->where('product_id', $entry->product_id)
                ->when(
                    $entry->product_variant_id,
                    fn ($q) => $q->where('product_variant_id', $entry->product_variant_id),
                    fn ($q) => $q->whereNull('product_variant_id')
                )
                ->lockForUpdate()
                ->first();

            if (! $stock) {
                Log::warning('cancelled_order_stock_row_missing', ['order_id' => $order->id, 'ledger_id' => $entry->id]);

                continue;
            }

            $quantity = -$entry->quantity_delta;
            $before = $stock->quantity_available;
            $stock->increment('quantity_available', $quantity);

            InventoryLedger::create([
                'warehouse_id' => $stock->warehouse_id,
                'product_id' => $entry->product_id,
                'product_variant_id' => $entry->product_variant_id,
                'movement_type' => 'order_cancelled',
                'quantity_delta' => $quantity,
                'reserved_delta' => 0,
                'quantity_before' => $before,
                'quantity_after' => $before + $quantity,
                'reserved_before' => $stock->quantity_reserved,
                'reserved_after' => $stock->quantity_reserved,
                'reason' => $reason,
                'reference_type' => Order::class,
                'reference_id' => $order->id,
                'actor_id' => $actorId,
            ]);
        }
    }
}
