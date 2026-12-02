<?php

namespace App\Services\Payments;

use App\Models\Order;
use App\Models\Payment;
use RuntimeException;

/**
 * One payment aggregator (Enkap, Campay, ...). The admin picks which one new
 * online payments go through (PaymentSetting); a payment already started
 * always stays with the aggregator that started it (Payment::$provider).
 */
interface PaymentGateway
{
    /** Stored in payments.provider and payment_settings.active_provider. */
    public function key(): string;

    /** Shown in the admin. */
    public function label(): string;

    /** @return list<string> Payment::ONLINE_METHODS this aggregator can take. */
    public function supportedMethods(): array;

    /** True once the API keys this aggregator needs are filled in. */
    public function isConfigured(): bool;

    /** Calls the aggregator's API with the configured keys. */
    public function checkConnection(): void;

    /**
     * Starts (or restarts, for a retry) the payment with this aggregator and
     * records it on $payment: its provider, transaction reference and, for a
     * redirect flow, checkout_url.
     *
     * @throws RuntimeException with a message the shopper can read
     */
    public function initiate(Order $order, Payment $payment): void;

    /** Re-checks the payment's authoritative status and applies it. */
    public function refreshStatus(Payment $payment): string;
}
