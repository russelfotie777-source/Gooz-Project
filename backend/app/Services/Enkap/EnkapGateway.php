<?php

namespace App\Services\Enkap;

use App\Models\Order;
use App\Models\Payment;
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

    public function isConfigured(): bool
    {
        return filled(config('services.enkap.consumer_key'))
            && filled(config('services.enkap.consumer_secret'))
            && filled(config('services.enkap.merchant_username'));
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
