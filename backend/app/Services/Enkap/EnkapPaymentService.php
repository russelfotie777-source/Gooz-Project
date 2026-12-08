<?php

namespace App\Services\Enkap;

use App\Models\Order;
use App\Models\Payment;
use Illuminate\Http\Client\Response;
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
        // Seen live: the hosted payment session ran out before the shopper
        // paid — it can't be paid any more, so it's a failure, not "pending".
        'EXPIRED' => 'échoué',
    ];

    public function __construct(
        private readonly EnkapClient $client,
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
        $merchantReference = $this->mayHaveBeenSentBefore($payment)
            ? $this->retryReference($order)
            : $order->order_reference;

        $response = $this->sendOrder($order, $payment, $merchantReference);

        // The order's own reference can still have reached Enkap without us
        // knowing it (a call that timed out after Enkap stored it, a process
        // killed mid-request): every retry would then be refused forever.
        // Refused once → retried right away with a fresh reference.
        if (! $response->successful()
            && $merchantReference === $order->order_reference
            && str_contains($response->body(), 'OBJECT_ALREADY_EXISTS')) {
            $merchantReference = $this->retryReference($order);
            $response = $this->sendOrder($order, $payment, $merchantReference);
        }

        $data = $response->json();

        if (! $response->successful() || ! is_array($data)
            || empty($data['orderTransactionId']) || empty($data['redirectUrl'])) {
            Log::error('enkap_order_creation_failed', [
                'order_id' => $order->id,
                'merchant_reference' => $merchantReference,
                'status' => $response->status(),
                'body' => $data ?? $response->body(),
            ]);

            throw new RuntimeException('Unable to create the Enkap payment order.');
        }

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
     * Whether the order's own reference may already have been sent to Enkap
     * for this payment: an earlier transaction exists, or an earlier start
     * failed (CheckoutController marks it INIT_FAILED) — possibly after
     * Enkap had stored it.
     */
    private function mayHaveBeenSentBefore(Payment $payment): bool
    {
        return filled($payment->merchant_reference) || $payment->provider_status === 'INIT_FAILED';
    }

    private function retryReference(Order $order): string
    {
        return $order->order_reference.'-R'.strtoupper(Str::random(4));
    }

    private function sendOrder(Order $order, Payment $payment, string $merchantReference): Response
    {
        return $this->client->post('/api/order', [
            'merchantReference' => $merchantReference,
            'description' => "Commande {$order->order_reference}",
            'totalAmount' => (float) $payment->amount,
            'currency' => 'XAF',
            'phoneNumber' => $this->localPhoneNumber($order->shipping_phone),
            'langKey' => $order->shopperLocale(),
        ], [
            'x-dev-smobilpal-merchant' => config('services.enkap.merchant_username'),
        ]);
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
     * Queries Enkap for one transaction's current authoritative status.
     * Safe to call repeatedly — from the webhook, the customer return page,
     * or a manual admin recheck. Deliberately re-verifies against this GET
     * endpoint rather than trusting the webhook's own body, since Maviance's
     * own notification payload formats are inconsistently documented across
     * providers (MTN vs generic) — this endpoint is the single source of truth.
     */
    public function fetchStatus(string $transactionReference): ?array
    {
        // An outage is a null, never an exception (PaymentGateway's
        // contract): a throw here used to abort the re-check of every other
        // attempt of the payment, and the shopper's polling with it.
        try {
            $response = $this->client->get('/api/order/status', [
                'txid' => $transactionReference,
            ]);
        } catch (RuntimeException $e) {
            Log::warning('enkap_status_check_failed', [
                'transaction_reference' => $transactionReference,
                'message' => $e->getMessage(),
            ]);

            return null;
        }

        if (! $response->successful()) {
            Log::warning('enkap_status_check_failed', [
                'transaction_reference' => $transactionReference,
                'status' => $response->status(),
                'body' => $response->body(),
            ]);

            return null;
        }

        // {"status": "CREATED"} — confirmed live against the real API
        // (the WSO2 devportal's swagger wrongly described this as a bare
        // JSON string response).
        $providerStatus = (string) $response->json('status');

        // Order confirmation, cart cleanup and shopper notifications are
        // shared by every aggregator — see PaymentGatewayManager::refresh().
        return [
            'status' => self::STATUS_MAP[$providerStatus] ?? null,
            'provider_status' => $providerStatus,
        ];
    }
}
