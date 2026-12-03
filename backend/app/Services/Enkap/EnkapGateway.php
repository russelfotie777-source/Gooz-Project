<?php

namespace App\Services\Enkap;

use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentAttempt;
use App\Services\Payments\PaymentGateway;

/**
 * Maviance/Enkap as one of the switchable payment aggregators. Mobile money
 * only, always through Enkap's hosted payment page (redirect).
 */
class EnkapGateway implements PaymentGateway
{
    public function __construct(
        private readonly EnkapPaymentService $payments,
        private readonly EnkapClient $client,
    ) {}

    public function key(): string
    {
        return 'enkap';
    }

    public function label(): string
    {
        return 'Maviance (Enkap)';
    }

    public function supportedMethods(): array
    {
        return ['mobile_money'];
    }

    public function flow(string $paymentMethod): string
    {
        return 'redirect';
    }

    public function canStillBePaid(PaymentAttempt $attempt): bool
    {
        // CREATED: the payment page exists but the shopper never started
        // paying on it — no prompt is waiting on their phone, and they left
        // the page to come back to us. Anything else (INITIALISED, QUEUED,
        // IN_PROGRESS, not checked yet) may still go through on its own.
        return $attempt->provider_status !== 'CREATED';
    }

    public function hasApiCredentials(): bool
    {
        return filled(config('services.enkap.consumer_key'))
            && filled(config('services.enkap.consumer_secret'))
            && filled(config('services.enkap.merchant_username'));
    }

    public function webhookUrl(): string
    {
        // Enkap calls it back with "/{merchantReference}" appended, and must
        // carry ?token=<ENKAP_WEBHOOK_TOKEN> (see EnkapWebhookController).
        // The configured URL may include that token: never shown, the query
        // string is cut off.
        $configured = (string) config('services.enkap.notification_url');

        return $configured !== '' ? strtok($configured, '?') : url('/api/v1/webhooks/enkap');
    }

    public function missingSettings(): array
    {
        return array_keys(array_filter([
            'clés API (ENKAP_CONSUMER_KEY, ENKAP_CONSUMER_SECRET, ENKAP_MERCHANT_USERNAME)' => ! $this->hasApiCredentials(),
            // Without it every Enkap notification is refused (EnkapWebhookController).
            'jeton webhook (ENKAP_WEBHOOK_TOKEN)' => blank(config('services.enkap.webhook_token')),
        ]));
    }

    public function checkConnection(): void
    {
        $this->client->forgetAccessToken();
        $this->client->accessToken();
    }

    public function initiate(Order $order, Payment $payment): void
    {
        $this->payments->createOrder($order, $payment);
    }

    public function fetchStatus(string $transactionReference): ?array
    {
        return $this->payments->fetchStatus($transactionReference);
    }
}
