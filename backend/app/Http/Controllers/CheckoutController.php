<?php

namespace App\Http\Controllers;

use App\Http\Requests\Order\CheckoutRequest;
use App\Http\Resources\OrderResource;
use App\Jobs\SendPushNotificationJob;
use App\Models\Coupon;
use App\Models\InventoryLedger;
use App\Models\Order;
use App\Models\Payment;
use App\Models\Stock;
use App\Services\DeliveryFeeCalculator;
use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;

class CheckoutController extends Controller
{
    public function __construct(
        private readonly DeliveryFeeCalculator $deliveryFeeCalculator,
        private readonly PaymentGatewayManager $gateways,
    ) {}

    public function store(CheckoutRequest $request): OrderResource
    {
        // Online methods go through whichever aggregator the admin made
        // active (see PaymentGatewayManager) — checked up front, before any
        // stock is touched, so a method that aggregator doesn't offer (card
        // while Enkap is active) is refused cleanly.
        $paymentMethod = $request->validated('payment_method');
        $isOnline = in_array($paymentMethod, Payment::ONLINE_METHODS, true);
        $gateway = $isOnline ? $this->gateways->active() : null;

        if ($gateway && ! in_array($paymentMethod, $gateway->supportedMethods(), true)) {
            throw ValidationException::withMessages([
                'payment_method' => ['Ce moyen de paiement est momentanément indisponible. Veuillez en choisir un autre.'],
            ]);
        }

        // Set to false below when store() hands back an already-existing
        // order instead of creating a new one (see the pending-order check)
        // — the notification + Enkap order-creation that follow the
        // transaction only make sense for a genuinely new order, not a
        // deduped retry of one already handled by the first request.
        $isNewOrder = true;

        $order = DB::transaction(function () use ($request, &$isNewOrder, $gateway, $isOnline) {
            // Locked here (not just read) so a second request for the same
            // cart — a double-tap, a client retry after a timed-out
            // response, or genuine concurrency — serializes behind this
            // one instead of racing it. For cash orders this alone closes
            // the gap: is_active flips to false before the transaction
            // commits (see below), so the second request's own locked
            // SELECT ... WHERE is_active = true simply finds no row once
            // it's unblocked. Mobile-money orders deliberately leave the
            // cart active until payment clears (see the comment further
            // down), so they need the extra pending-order check below too.
            $cart = $request->user()->carts()
                ->where('is_active', true)
                ->with('items.product', 'items.variant')
                ->lockForUpdate()
                ->first();

            if (! $cart || $cart->items->isEmpty()) {
                throw ValidationException::withMessages([
                    'cart' => ['Votre panier est vide.'],
                ]);
            }

            // A retry of a mobile-money payment that's already in flight
            // goes through PaymentController::refresh() on the EXISTING
            // order (see its own docblock) — it never comes back through
            // this endpoint. So if this exact cart already has an order
            // whose payment hasn't resolved yet, this request can only be a
            // duplicate submission of the checkout itself: hand back that
            // same order instead of placing a second one.
            $pendingOrder = $cart->orders()
                ->whereHas('payment', fn ($q) => $q->where('payment_status', 'en_attente'))
                ->latest('id')
                ->first();

            if ($pendingOrder) {
                $isNewOrder = false;

                return $pendingOrder;
            }

            $subtotal = 0;
            $lines = [];
            $ledgerEntries = [];

            foreach ($cart->items as $item) {
                if (! $item->variant) {
                    throw ValidationException::withMessages([
                        'cart' => ["Veuillez sélectionner une variante pour {$item->product->name}."],
                    ]);
                }

                array_push(
                    $ledgerEntries,
                    ...$this->decrementStock($item->product_id, $item->product_variant_id, $item->quantity)
                );

                $unitPrice = $item->variant->effectivePrice();

                $subtotal += $unitPrice * $item->quantity;

                $lines[] = [
                    'product_id' => $item->product_id,
                    'product_variant_id' => $item->product_variant_id,
                    'quantity' => $item->quantity,
                    'unit_price' => $unitPrice,
                ];
            }

            [$coupon, $discount] = $this->applyCoupon($request->validated('coupon_code'), $subtotal);

            $itemCount = $cart->items->sum('quantity');
            [$deliveryFee, $warehouseId] = $this->resolveDelivery($request, $itemCount);

            $total = $subtotal - $discount + $deliveryFee;

            $order = Order::create([
                'user_id' => $request->user()->id,
                'cart_id' => $cart->id,
                'coupon_id' => $coupon?->id,
                'order_reference' => 'ORD-'.now()->format('ymd').'-'.strtoupper(Str::random(6)),
                'status' => 'en_attente',
                'total_amount' => $total,
                'discount_amount' => $discount,
                'delivery_method' => $request->validated('delivery_method'),
                'warehouse_id' => $warehouseId,
                'delivery_fees' => $deliveryFee,
                'shipping_address' => $request->validated('shipping_address'),
                'delivery_note' => $request->validated('delivery_note'),
                'shipping_phone' => $request->validated('shipping_phone'),
                'shipping_latitude' => $request->validated('shipping_latitude'),
                'shipping_longitude' => $request->validated('shipping_longitude'),
            ]);

            $order->items()->createMany($lines);

            foreach ($ledgerEntries as $entry) {
                InventoryLedger::create($entry + [
                    'movement_type' => 'order',
                    'reference_type' => Order::class,
                    'reference_id' => $order->id,
                    'actor_id' => $request->user()->id,
                ]);
            }

            $order->payment()->create([
                'amount' => $total,
                'payment_method' => $request->validated('payment_method'),
                'provider' => $gateway?->key(),
                'payment_phone' => $isOnline ? $request->validated('payment_phone') : null,
                'payment_status' => 'en_attente',
            ]);

            // Online orders aren't final yet at this point — the customer
            // still has to complete payment with the aggregator (its hosted
            // page, or the prompt pushed to their phone), and that can fail
            // or be abandoned. Keeping the cart untouched means those items
            // are still there if that happens (see
            // PaymentStatusApplier::clearPurchasedCartItems(), called once
            // the payment actually clears). Cash orders have no such pending
            // step, so they're settled immediately as before.
            if (! $isOnline) {
                $cart->update(['is_active' => false]);
            }

            return $order;
        });

        // A deduped retry (see the pending-order check above) already got
        // this notification and its Enkap checkout session from the
        // original request — redoing either here would be the exact
        // duplicate-notification/redundant-session problem this fix exists
        // to avoid.
        if ($isNewOrder) {
            SendPushNotificationJob::dispatch(
                $request->user()->id,
                'Commande reçue',
                "Votre commande {$order->order_reference} a bien été enregistrée.",
                ['order_id' => $order->id]
            );

            // Card/mobile-money orders are started with the active
            // aggregator; the order itself is already committed above
            // regardless of whether this succeeds, so a failure here doesn't
            // lose the order — it just leaves the payment without a
            // transaction, which the frontend treats as "payment could not
            // be started" and offers a retry (see PaymentController::refresh).
            if ($gateway) {
                try {
                    $gateway->initiate($order, $order->payment);
                } catch (RuntimeException $e) {
                    Log::error($gateway->key().'_checkout_initiation_failed', [
                        'order_id' => $order->id,
                        'error' => $e->getMessage(),
                    ]);
                    // Kept so the frontend can tell the shopper why (e.g. a
                    // non-MTN/Orange number) and let them retry.
                    $order->payment->update([
                        'provider_status' => 'INIT_FAILED',
                        'provider_response' => ['error' => $e->getMessage()],
                    ]);
                }
            }
        }

        return new OrderResource($order->load(['items.product.brand', 'items.variant', 'payment', 'coupon', 'warehouse']));
    }

    /**
     * @return array{0: float, 1: ?int} [delivery_fee, warehouse_id]
     */
    private function resolveDelivery(CheckoutRequest $request, int $itemCount): array
    {
        if ($request->validated('delivery_method') === 'retrait') {
            return [0, (int) $request->validated('warehouse_id')];
        }

        try {
            $result = $this->deliveryFeeCalculator->calculate(
                (float) $request->validated('shipping_latitude'),
                (float) $request->validated('shipping_longitude'),
                $itemCount
            );
        } catch (RuntimeException $e) {
            throw ValidationException::withMessages([
                'shipping_latitude' => [$e->getMessage()],
            ]);
        }

        return [$result['fee'], $result['warehouse']->id];
    }

    /**
     * @return array{0: ?Coupon, 1: float}
     */
    private function applyCoupon(?string $code, float $subtotal): array
    {
        if (! $code) {
            return [null, 0];
        }

        $coupon = Coupon::query()->where('code', strtoupper($code))->lockForUpdate()->first();

        if (! $coupon || ! $coupon->isValidFor($subtotal)) {
            throw ValidationException::withMessages([
                'coupon_code' => ['Ce code promo est invalide ou n\'est plus utilisable.'],
            ]);
        }

        $discount = $coupon->calculateDiscount($subtotal);

        $coupon->increment('used_count');

        return [$coupon, $discount];
    }

    /**
     * @return array<int, array<string, mixed>> partial InventoryLedger rows (movement_type/reference/actor filled in by the caller)
     */
    private function decrementStock(int $productId, ?int $variantId, int $quantity): array
    {
        $stocks = Stock::query()
            ->where('product_id', $productId)
            ->when(
                $variantId,
                fn ($q) => $q->where('product_variant_id', $variantId),
                fn ($q) => $q->whereNull('product_variant_id')
            )
            ->lockForUpdate()
            ->orderByDesc('quantity_available')
            ->get();

        $remaining = $quantity;
        $entries = [];

        foreach ($stocks as $stock) {
            if ($remaining <= 0) {
                break;
            }

            $take = min($stock->quantity_available - $stock->quantity_reserved, $remaining);

            if ($take > 0) {
                $before = $stock->quantity_available;
                $stock->decrement('quantity_available', $take);
                $remaining -= $take;

                $entries[] = [
                    'warehouse_id' => $stock->warehouse_id,
                    'product_id' => $productId,
                    'product_variant_id' => $variantId,
                    'quantity_delta' => -$take,
                    'reserved_delta' => 0,
                    'quantity_before' => $before,
                    'quantity_after' => $before - $take,
                    'reserved_before' => $stock->quantity_reserved,
                    'reserved_after' => $stock->quantity_reserved,
                    'reason' => null,
                    'meta' => null,
                ];
            }
        }

        if ($remaining > 0) {
            throw ValidationException::withMessages([
                'stock' => ['Stock insuffisant pour un des articles du panier.'],
            ]);
        }

        return $entries;
    }
}
