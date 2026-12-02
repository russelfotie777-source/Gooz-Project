<?php

namespace App\Services\Payments;

use App\Models\Payment;
use App\Models\PaymentSetting;
use App\Services\Campay\CampayGateway;
use App\Services\Enkap\EnkapGateway;
use InvalidArgumentException;

/**
 * Entry point for everything payment-aggregator related:
 *  - active(): the one NEW payments (and retries) go through, chosen in the admin;
 *  - forPayment(): the one that handled an existing payment — status checks
 *    must go back to it even after the admin switched aggregators.
 */
class PaymentGatewayManager
{
    public function __construct(
        private readonly EnkapGateway $enkap,
        private readonly CampayGateway $campay,
    ) {}

    /** @return array<string, PaymentGateway> keyed by PaymentGateway::key() */
    public function all(): array
    {
        return [
            $this->enkap->key() => $this->enkap,
            $this->campay->key() => $this->campay,
        ];
    }

    public function has(string $key): bool
    {
        return array_key_exists($key, $this->all());
    }

    public function get(string $key): PaymentGateway
    {
        return $this->all()[$key] ?? throw new InvalidArgumentException("Unknown payment provider [{$key}].");
    }

    public function active(): PaymentGateway
    {
        return $this->all()[PaymentSetting::activeProvider()] ?? $this->enkap;
    }

    public function forPayment(Payment $payment): PaymentGateway
    {
        // Payments created before several aggregators existed have no
        // provider: they all went through Enkap.
        return $this->all()[$payment->provider ?? $this->enkap->key()] ?? $this->enkap;
    }
}
