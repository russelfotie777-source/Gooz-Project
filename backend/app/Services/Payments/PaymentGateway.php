<?php

namespace App\Services\Payments;

use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentAttempt;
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

    /**
     * How the shopper completes a payment by $paymentMethod here:
     * "redirect" — on the aggregator's own payment page;
     * "push" — by confirming a prompt sent straight to their phone,
     * without leaving the site.
     */
    public function flow(string $paymentMethod): string;

    /**
     * Whether the shopper can still complete this pending attempt on their
     * own, without coming back to us: a prompt sitting on their phone, a
     * payment page they've started. False when it provably can't be paid
     * any more (e.g. a payment page nobody opened). Decides whether
     * replacing it needs the shopper's explicit go-ahead
     * (PendingPaymentConflictException).
     */
    public function canStillBePaid(PaymentAttempt $attempt): bool;

    /**
     * What is still missing on the server for this aggregator to take
     * payments end to end — API keys AND what authenticates its webhook
     * (without it every callback is refused and payments are only ever
     * confirmed by polling). Shown in the admin; empty once ready.
     *
     * @return list<string>
     */
    public function missingSettings(): array;

    /** True once the API keys are filled in — enough to test the connection. */
    public function hasApiCredentials(): bool;

    /** Where this aggregator must send its callbacks — to declare on its side (shown in the admin). */
    public function webhookUrl(): string;

    /** Calls the aggregator's API with the configured keys. */
    public function checkConnection(): void;

    /**
     * Starts (or restarts, for a retry) the payment with this aggregator and
     * records it on $payment: its provider, transaction reference and, for a
     * redirect flow, checkout_url.
     *
     * @throws PaymentUserException with a message the shopper can read
     *                               (PaymentOutcomeUnknownException when the
     *                               request was sent but its answer never came)
     * @throws RuntimeException technical, not for the shopper
     */
    public function initiate(Order $order, Payment $payment): void;

    /**
     * Reads one transaction's authoritative status from the aggregator.
     * Applying it (to the payment, the order, the cart) is not the
     * aggregator's job: PaymentGatewayManager::refresh() does it the same
     * way for all of them, across every attempt of the payment.
     *
     * Returns the app's own status ("status", null when the aggregator's
     * one is unknown to us — the attempt then stays as it is) and the raw
     * one ("provider_status"); or null when the aggregator couldn't be
     * reached — nothing is changed then. Never throws: an outage is a null.
     *
     * An aggregator that answers it has no such transaction (e.g. a Campay
     * payment link nobody opened) DID answer: that's a status-null result,
     * not a null — nobody can have paid on it.
     *
     * When the aggregator reports them, "amount", "currency" and
     * "external_reference" (the reference we sent) are returned too: a
     * transaction reported paid confirms the order only if they match.
     *
     * @return array{status: ?string, provider_status: string, amount?: mixed, currency?: mixed, external_reference?: mixed}|null
     */
    public function fetchStatus(string $transactionReference): ?array;
}
