<?php

namespace App\Services\Enkap;

use App\Models\Order;
use App\Models\Payment;
use App\Services\Payments\PaymentStatusApplier;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;

class EnkapPaymentService
{
    // Maps Enkap's provider-specific status vocabulary (from GET
    // /api/order/{txid}/status) onto the app's existing payment_status
    // enum (en_attente/payé/échoué/remboursé), so the rest of the app
    // (PaymentResource, frontend PaymentStatus type) never needs to learn
    // Enkap's status names — those stay visible only via provider_status.
    private const STATUS_MAP = [
        'CREATED' => 'en_attente',
        'INITIALISED' => 'en_attente',
        'QUEUED' => 'en_attente',
        'IN_PROGRESS' => 'en_attente',
        'CONFIRMED' => 'payé',
        'SUCCESS' => 'payé',
        'FAILED' => 'échoué',
        'CANCELED' => 'échoué',
    ];

    public function __construct(
        private readonly EnkapClient $client,
        private readonly PaymentStatusApplier $statusApplier,
    ) {}

    /**
     * Registers the order with Enkap and returns the checkout redirect URL
     * the customer must be sent to. Persists Enkap's transaction id and the
     * redirect URL on the Payment record.
     */
    public function createOrder(Order $order, Payment $payment): string
    {
        // Confirmed live against the real API: Enkap rejects a second
        // /api/order call that reuses a merchantReference it already saw
        // ("OBJECT_ALREADY_EXISTS"), even if that first attempt failed. The
        // very first attempt uses the order's own reference (readable,
        // matches what the customer already saw); a retry needs a distinct
        // one. Stored on the payment — not the order, which never changes —
        // so the webhook (called back by Enkap with whichever value we sent)
        // can still resolve to the right order (see Order::findByAnyReference()).
        $merchantReference = $payment->merchant_reference
            ? $order->order_reference.'-R'.strtoupper(Str::random(4))
            : $order->order_reference;

        $response = $this->client->post('/api/order', [
            'merchantReference' => $merchantReference,
            'description' => "Commande {$order->order_reference}",
            'totalAmount' => (float) $payment->amount,
            'currency' => 'XAF',
            'phoneNumber' => $this->localPhoneNumber($order->shipping_phone),
            'langKey' => 'fr',
        ], [
            'x-dev-smobilpal-merchant' => config('services.enkap.merchant_username'),
        ]);

        if (! $response->successful()) {
            Log::error('enkap_order_creation_failed', [
                'order_id' => $order->id,
                'status' => $response->status(),
                'body' => $response->json() ?? $response->body(),
            ]);

            throw new RuntimeException('Unable to create the Enkap payment order.');
        }

        $data = $response->json();

        $payment->update([
            'provider' => 'enkap',
            'merchant_reference' => $merchantReference,
            'transaction_reference' => $data['orderTransactionId'],
            'checkout_url' => $data['redirectUrl'],
            'provider_response' => $data,
            // Reset back to pending — matters for a retry after a prior
            // "échoué", otherwise that stale status would make the very next
            // refresh() call think it still needs a fresh order instead of
            // actually checking this new transaction (see
            // PaymentController::refresh()).
            'payment_status' => 'en_attente',
            'provider_status' => null,
        ]);

        return $data['redirectUrl'];
    }

    /**
     * Enkap's hosted payment page prefills its "mobile money number" field
     * with whatever we send and already has the country fixed (its own flag
     * selector) — a number that still carries a "+237"/"237" country code or
     * a local leading "0" (however the shopper happened to type it; our own
     * shipping_phone validation just requires 8-15 digits, not one specific
     * shape) fails Enkap's own "valid mobile money number" check there.
     * Cameroon mobile numbers are always 9 digits in local form, so the last
     * 9 digits of whatever we were given is that local number regardless of
     * which prefix (if any) it arrived with.
     */
    private function localPhoneNumber(string $phone): string
    {
        $digits = preg_replace('/\D+/', '', $phone);

        return strlen($digits) > 9 ? substr($digits, -9) : $digits;
    }

    /**
     * Queries Enkap for the current authoritative status and applies it to
     * the payment (and, on a newly-confirmed payment, the order). Safe to
     * call repeatedly — from the webhook, the customer return page, or a
     * manual admin recheck. Deliberately re-verifies against this GET
     * endpoint rather than trusting the webhook's own body, since Maviance's
     * own notification payload formats are inconsistently documented across
     * providers (MTN vs generic) — this endpoint is the single source of truth.
     */
    public function refreshStatus(Payment $payment): string
    {
        if (! $payment->transaction_reference) {
            return $payment->payment_status;
        }

        $response = $this->client->get('/api/order/status', [
            'txid' => $payment->transaction_reference,
        ]);

        if (! $response->successful()) {
            Log::warning('enkap_status_check_failed', [
                'payment_id' => $payment->id,
                'status' => $response->status(),
                'body' => $response->body(),
            ]);

            return $payment->payment_status;
        }

        // {"status": "CREATED"} — confirmed live against the real API
        // (the WSO2 devportal's swagger wrongly described this as a bare
        // JSON string response).
        $providerStatus = (string) $response->json('status');
        $mapped = self::STATUS_MAP[$providerStatus] ?? $payment->payment_status;

        // Order confirmation, cart cleanup and shopper notifications are
        // shared by every aggregator — see PaymentStatusApplier.
        return $this->statusApplier->apply($payment, $mapped, $providerStatus);
    }
}
