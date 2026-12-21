<?php

namespace App\Http\Controllers;

use App\Exceptions\PendingPaymentConflictException;
use App\Http\Requests\Order\CheckoutRequest;
use App\Http\Resources\OrderResource;
use App\Jobs\SendPushNotificationJob;
use App\Models\Cart;
use App\Models\Coupon;
use App\Models\InventoryLedger;
use App\Models\Order;
use App\Models\Payment;
use App\Models\Stock;
use App\Services\DeliveryFeeCalculator;
use App\Services\Orders\OrderCancellation;
use App\Services\Payments\PaymentGatewayManager;
use App\Services\Payments\PaymentOutcomeUnknownException;
use App\Services\Payments\PaymentUserException;
use App\Services\StaffAlerts;
use App\Support\MobileMoneyNumber;
use Illuminate\Database\Eloquent\Collection;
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
        private readonly OrderCancellation $orderCancellation,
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

        // A prompt pushed straight to a phone needs a Cameroonian mobile
        // money number — the one given, or else the delivery number (which
        // only has to be a phone number). Refused here, before the order
        // takes any stock, rather than by the aggregator after.
        if ($gateway && $gateway->flow($paymentMethod) === 'push'
            && ! MobileMoneyNumber::isValid($request->validated('payment_phone') ?: $request->validated('shipping_phone'))) {
            throw ValidationException::withMessages([
                'payment_phone' => [MobileMoneyNumber::INVALID_MESSAGE],
            ]);
        }

        // Set to false below when store() hands back an already-existing
        // order instead of creating a new one (see the pending-order check)
        // — the notification + Enkap order-creation that follow the
        // transaction only make sense for a genuinely new order, not a
        // deduped retry of one already handled by the first request.
        $isNewOrder = true;

        // An earlier online order of this same cart still waiting for its
        // payment may get replaced below — unless this request is that very
        // checkout submitted again. That's only safe once its aggregator has
        // confirmed the money never arrived — asked here, before the
        // transaction, since it's an HTTP call. An order whose status
        // couldn't be confirmed is never replaced; one whose payment request
        // the shopper can still validate is only replaced once they chose
        // to abandon it (PendingPaymentConflictException).
        $verifiedStaleOrderIds = $this->recheckReplaceableOrders($request);
        $replacesLiveRequest = $request->boolean('replace_pending');

        $order = DB::transaction(function () use ($request, &$isNewOrder, $gateway, $isOnline, $verifiedStaleOrderIds, $replacesLiveRequest) {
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
            //
            // Only while that order is still in progress, though
            // (isHandedBack). An order whose payment was abandoned weeks ago
            // would otherwise be handed back forever — with its dead payment
            // page, through an aggregator the admin may have switched away
            // from — and the shopper could never check out this cart again.
            //
            // And only if this request IS that checkout (isSameCheckout): a
            // shopper back from the payment page who changed the cart, the
            // payment method, the delivery or the coupon is placing a new
            // order. Handing back the old one silently dropped those changes
            // (wrong items and amount, no way to switch to cash, sent back to
            // the old payment page).
            //
            // Every other unpaid order of this cart (abandoned, failed, or
            // superseded by this new checkout) is being re-ordered right
            // now: once its aggregator has confirmed it was never paid, it is
            // cancelled (stock and coupon given back) and a new one placed —
            // never left holding stock beside the new one. Money that still
            // arrives for it is recorded and listed for a refund
            // (PaymentIncident).
            $unpaidOrders = $this->unpaidOnlineOrders($cart);

            foreach ($unpaidOrders as $unpaidOrder) {
                if ($this->isHandedBack($unpaidOrder) && $this->isSameCheckout($unpaidOrder, $request, $cart)) {
                    $isNewOrder = false;

                    return $unpaidOrder;
                }
            }

            foreach ($unpaidOrders as $pendingOrder) {
                if (! in_array($pendingOrder->id, $verifiedStaleOrderIds, true)) {
                    throw ValidationException::withMessages([
                        'payment' => ["Le paiement de votre commande {$pendingOrder->order_reference} est en cours de vérification. Réessayez dans quelques instants."],
                    ]);
                }

                // Re-checked under row locks first: if a webhook confirmed
                // its payment in the meantime, it is left alone.
                $this->orderCancellation->cancelIfUnpaid(
                    $pendingOrder,
                    $request->user()->id,
                    $replacesLiveRequest
                        ? 'Commande remplacée par une nouvelle commande du même panier : le client a abandonné sa demande de paiement en cours.'
                        : 'Paiement jamais abouti : commande remplacée par une nouvelle commande du même panier.',
                    'ABANDONED'
                );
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
                'locale' => $request->validated('locale'),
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
        // this notification and its payment from the original request —
        // redoing either here would notify twice and start a second payment.
        //
        // From here on the order is committed: nothing below may turn this
        // response into an error — the shopper would see a failed checkout
        // for an order that exists and holds stock, and a re-submission
        // would hand it back without ever starting its payment.
        if ($isNewOrder) {
            // The admin team: a cash order is to prepare right away (an
            // online one only once paid, see PaymentStatusApplier), and the
            // stock it just took may have run low. Never throws.
            if (! $isOnline) {
                StaffAlerts::orderToPrepare($order);
            }
            StaffAlerts::stockAfterOrder($order);

            // "Order received" only for a cash order, which is final now. An
            // online one isn't until it's paid: the shopper is told then
            // (PaymentStatusApplier, "Votre paiement a été confirmé"), not
            // before a payment that may never happen.
            if (! $isOnline) {
                try {
                    SendPushNotificationJob::dispatch(
                        $request->user()->id,
                        'Commande reçue',
                        "Votre commande {$order->order_reference} a bien été enregistrée.",
                        ['order_id' => $order->id]
                    );
                } catch (\Throwable $e) {
                    Log::error('checkout_push_notification_dispatch_failed', [
                        'order_id' => $order->id,
                        'message' => $e->getMessage(),
                    ]);
                }
            }

            // Card/mobile-money orders are started with the active
            // aggregator. A failure here doesn't lose the order — it just
            // leaves the payment without a transaction, which the frontend
            // treats as "payment could not be started" and offers a retry
            // (see PaymentController::refresh).
            if ($gateway) {
                try {
                    $this->gateways->startAttempt($order, $order->payment, $gateway);
                } catch (\Throwable $e) {
                    Log::error($gateway->key().'_checkout_initiation_failed', [
                        'order_id' => $order->id,
                        'exception' => $e::class,
                        'error' => $e->getMessage(),
                    ]);
                    // Kept so the frontend can tell the shopper why (e.g. a
                    // non-MTN/Orange number) and let them retry — only a
                    // message written for them; anything technical becomes
                    // a generic one. A start whose outcome is unknown was
                    // already recorded as UNCONFIRMED by startAttempt().
                    try {
                        $order->payment->update([
                            'provider_status' => $e instanceof PaymentOutcomeUnknownException ? 'UNCONFIRMED' : 'INIT_FAILED',
                            'provider_response' => ['error' => PaymentUserException::messageFor($e)],
                        ]);
                    } catch (\Throwable $e) {
                        Log::error('checkout_initiation_failure_not_recorded', [
                            'order_id' => $order->id,
                            'message' => $e->getMessage(),
                        ]);
                    }
                }
            }
        }

        return new OrderResource($order->load(['items.product.brand', 'items.variant', 'payment', 'coupon', 'warehouse']));
    }

    /**
     * Asks the aggregator(s) for the real status of every unpaid online
     * order of the shopper's active cart that store() would replace (i.e.
     * not the in-progress one this request is a re-submission of). One that
     * turns out paid gets confirmed right here (PaymentStatusApplier) and so
     * is no longer a candidate for replacement.
     *
     * One whose payment request the shopper can still validate on their own
     * (a prompt on their phone, a payment page they started) is not
     * replaced behind their back — they could validate it after and pay for
     * an order that no longer exists. Unless they already chose to abandon
     * it (replace_pending), they're asked first.
     *
     * @return list<int> ids of the orders confirmed still unpaid by their
     *                   aggregator — the only ones store() may cancel
     *
     * @throws PendingPaymentConflictException
     */
    private function recheckReplaceableOrders(CheckoutRequest $request): array
    {
        $cart = $request->user()->carts()->where('is_active', true)->with('items')->first();

        if (! $cart) {
            return [];
        }

        $verified = [];

        $replaceable = $this->unpaidOnlineOrders($cart)
            ->reject(fn (Order $order) => $this->isHandedBack($order) && $this->isSameCheckout($order, $request, $cart));

        foreach ($replaceable as $order) {
            try {
                if (! $this->gateways->confirmUnpaid($order->payment)) {
                    continue;
                }
            } catch (\Throwable $e) {
                Log::warning('stale_order_status_check_failed', [
                    'order_id' => $order->id,
                    'message' => $e->getMessage(),
                ]);

                continue;
            }

            if (! $request->boolean('replace_pending') && $this->gateways->liveRequest($order->payment)) {
                throw new PendingPaymentConflictException(
                    $order,
                    $order->payment->refresh(),
                    $this->gateways->retryAvailableAt($order->payment),
                );
            }

            $verified[] = $order->id;
        }

        return $verified;
    }

    /**
     * Online orders of this cart not paid (yet): payment pending or failed.
     *
     * @return Collection<int, Order> newest first
     */
    private function unpaidOnlineOrders(Cart $cart): Collection
    {
        return $cart->orders()
            ->where('status', 'en_attente')
            ->whereHas('payment', fn ($q) => $q
                ->whereIn('payment_status', ['en_attente', 'échoué'])
                ->whereIn('payment_method', Payment::ONLINE_METHODS))
            ->with('payment', 'items', 'coupon')
            ->latest('id')
            ->get();
    }

    /** A pending order still in progress: a re-submitted checkout gets it back. */
    private function isHandedBack(Order $order): bool
    {
        return $order->payment->payment_status === 'en_attente' && $this->gateways->isInProgress($order);
    }

    /**
     * Whether this request is the very checkout $order was placed from,
     * submitted again (a double tap, a client retry after a timed-out
     * response, a reload of the payment step) — rather than a new one. A
     * genuine re-submission sends exactly the same thing; any difference in
     * what the order is made of (items, payment method and number, delivery,
     * coupon, contact details) means the shopper changed their mind.
     */
    private function isSameCheckout(Order $order, CheckoutRequest $request, Cart $cart): bool
    {
        $payment = $order->payment;
        $paymentMethod = $request->validated('payment_method');

        if ($payment->payment_method !== $paymentMethod
            || $order->delivery_method !== $request->validated('delivery_method')
            || (string) $order->shipping_phone !== (string) $request->validated('shipping_phone')
            || (string) $order->shipping_address !== (string) $request->validated('shipping_address')
            || (string) $order->delivery_note !== (string) $request->validated('delivery_note')
            || strtoupper((string) $order->coupon?->code) !== strtoupper((string) $request->validated('coupon_code'))) {
            return false;
        }

        $sameDelivery = $order->delivery_method === 'retrait'
            ? (int) $order->warehouse_id === (int) $request->validated('warehouse_id')
            : $this->sameCoordinate($order->shipping_latitude, $request->validated('shipping_latitude'))
                && $this->sameCoordinate($order->shipping_longitude, $request->validated('shipping_longitude'));

        if (! $sameDelivery) {
            return false;
        }

        // The number the mobile money prompt goes to: the one given, or the
        // delivery number. Compared on the local 9 digits — the payment
        // stores it in international form once Campay has been called.
        if ($paymentMethod === 'mobile_money'
            && $this->localPhone($payment->payment_phone ?: $order->shipping_phone)
                !== $this->localPhone($request->validated('payment_phone') ?: $request->validated('shipping_phone'))) {
            return false;
        }

        $lines = fn ($items) => $items
            ->map(fn ($item) => $item->product_id.':'.($item->product_variant_id ?? '-').':'.$item->quantity)
            ->sort()
            ->values()
            ->all();

        return $lines($order->items) === $lines($cart->items);
    }

    private function sameCoordinate(mixed $stored, mixed $requested): bool
    {
        if ($stored === null || $requested === null) {
            return $stored === $requested;
        }

        // Stored with 7 decimals: compared at that precision.
        return abs((float) $stored - (float) $requested) < 0.000001;
    }

    /** The local 9 digits, so "237670000000" and "670000000" compare equal. */
    private function localPhone(?string $phone): string
    {
        $digits = preg_replace('/\D+/', '', (string) $phone);

        return strlen($digits) > 9 ? substr($digits, -9) : $digits;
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
            $this->deliveryFeeCalculator->assertDeliverable(
                (float) $request->validated('shipping_latitude'),
                (float) $request->validated('shipping_longitude')
            );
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
