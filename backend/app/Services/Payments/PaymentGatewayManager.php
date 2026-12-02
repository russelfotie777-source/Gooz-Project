<?php

namespace App\Services\Payments;

use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentAttempt;
use App\Models\PaymentSetting;
use App\Services\Campay\CampayGateway;
use App\Services\Enkap\EnkapGateway;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use RuntimeException;

/**
 * Entry point for everything payment-aggregator related:
 *  - active(): the one NEW payments (and retries) go through, chosen in the admin;
 *  - forPayment(): the one that handled an existing payment;
 *  - startAttempt(): the only way a transaction is started with an
 *    aggregator — serialized per payment and refused while a previous one
 *    may still be confirmed, so a shopper can't end up charged twice;
 *  - refresh(): re-reads the status of EVERY attempt of a payment that is
 *    still pending, whichever aggregator handled it, and applies the result.
 */
class PaymentGatewayManager
{
    public function __construct(
        private readonly EnkapGateway $enkap,
        private readonly CampayGateway $campay,
        private readonly PaymentStatusApplier $statusApplier,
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

    /** See config/services.php "payments.retry_lock_minutes". */
    public static function retryLockMinutes(): int
    {
        return max(0, (int) config('services.payments.retry_lock_minutes', 5));
    }

    /**
     * Starts a transaction for $payment with $gateway — at checkout and for
     * every retry. Guarantees, in this order:
     *
     * 1. One at a time per payment (a lock): a double click, two tabs or a
     *    client retry after a timeout can't start two transactions at once.
     * 2. Never on a payment that is already paid or an order that was
     *    cancelled — whatever the request says.
     * 3. Never beside a transaction that may still be confirmed: every
     *    pending attempt is first re-checked with its own aggregator. If one
     *    went through, nothing new is started. If the latest one is still
     *    pending and recent, the shopper is asked to confirm it (or, for a
     *    payment page, sent back to the same page) instead of getting a
     *    second prompt they could also confirm.
     * 4. Every transaction started is recorded as a PaymentAttempt, so money
     *    that arrives later for an earlier attempt is still matched.
     *
     * @throws RuntimeException with a message the shopper can read
     */
    public function startAttempt(Order $order, Payment $payment, PaymentGateway $gateway, ?string $paymentPhone = null): void
    {
        $lock = Cache::lock('payment-attempt:'.$payment->id, 60);

        try {
            $lock->block(15);
        } catch (LockTimeoutException) {
            throw new RuntimeException('Un paiement est déjà en cours de lancement pour cette commande. Patientez quelques secondes.');
        }

        try {
            $payment->refresh();
            $order->refresh();

            if ($order->status === 'annulée') {
                throw new RuntimeException('Cette commande a été annulée et ne peut plus être payée.');
            }

            if (in_array($payment->payment_status, ['payé', 'remboursé'], true)) {
                return;
            }

            if ($payment->attempts()->where('status', 'en_attente')->exists()) {
                $this->refresh($payment);
                $payment->refresh();

                if ($payment->payment_status === 'payé') {
                    return;
                }

                $latest = $payment->attempts()->reorder()->latest('id')->first();

                if ($latest && $latest->status === 'en_attente' && $this->isRecent($latest)) {
                    if ($payment->flow() === 'redirect' && $payment->checkout_url) {
                        // Same payment page, still valid: sent back to it.
                        return;
                    }

                    throw new RuntimeException(
                        'Une demande de paiement est déjà en cours. Validez-la sur votre téléphone avec votre code secret, '
                        .'ou réessayez dans quelques minutes si vous ne l\'avez pas reçue.'
                    );
                }
            }

            if ($paymentPhone) {
                $payment->payment_phone = $paymentPhone;
            }

            $gateway->initiate($order, $payment);
            $this->recordAttempt($payment);
        } finally {
            $lock->release();
        }
    }

    /**
     * Re-reads the authoritative status of every attempt of $payment that is
     * still pending — from the webhook, the shopper's polling, a retry —
     * and applies the outcome:
     *  - any attempt paid → the payment is paid (and points at that attempt);
     *    two paid attempts means the shopper was charged twice: logged as
     *    critical so the extra one gets refunded;
     *  - otherwise the latest attempt's status.
     *
     * Safe to call repeatedly and concurrently (see PaymentStatusApplier).
     */
    public function refresh(Payment $payment): string
    {
        return $this->reconcile($payment)['status'];
    }

    /**
     * Re-checks $payment like refresh(), and answers whether it is now
     * CERTAIN that no money arrived for it: not paid, and every attempt
     * either failed or was just reported still pending by its aggregator.
     * An aggregator that couldn't be reached (or an attempt that can't be
     * looked up) means "not certain" — callers must then leave it alone.
     */
    public function confirmUnpaid(Payment $payment): bool
    {
        ['status' => $status, 'all_answered' => $allAnswered] = $this->reconcile($payment);

        return $allAnswered && ! in_array($status, ['payé', 'remboursé'], true);
    }

    /** @return array{status: string, all_answered: bool} */
    private function reconcile(Payment $payment): array
    {
        if ($payment->payment_status === 'remboursé') {
            return ['status' => $payment->payment_status, 'all_answered' => true];
        }

        $attempts = $payment->attempts()->get();

        if ($attempts->isEmpty()) {
            if (! $payment->transaction_reference) {
                // Never reached an aggregator (starting it failed): nothing can have been paid.
                return ['status' => $payment->payment_status, 'all_answered' => ! $payment->merchant_reference];
            }

            // Started before attempts were recorded and missed by the backfill.
            $this->recordAttempt($payment);
            $attempts = $payment->attempts()->get();
        }

        $paidBefore = $attempts->where('status', 'payé')->count();
        $changed = false;
        $allAnswered = true;

        foreach ($attempts as $attempt) {
            if ($attempt->status !== 'en_attente') {
                continue;
            }

            if (! $attempt->transaction_reference || ! $this->has($attempt->provider)) {
                $allAnswered = false;

                continue;
            }

            $result = $this->get($attempt->provider)->fetchStatus($attempt->transaction_reference);

            if ($result === null) {
                $allAnswered = false;

                continue;
            }

            $attempt->update([
                'status' => $result['status'] ?? $attempt->status,
                'provider_status' => $result['provider_status'],
            ]);
            $changed = true;
        }

        $paid = $attempts->where('status', 'payé');

        if ($paid->count() > 1 && $paid->count() > $paidBefore) {
            Log::critical('payment_collected_more_than_once', [
                'payment_id' => $payment->id,
                'order_id' => $payment->order_id,
                'amount' => $payment->amount,
                'paid_attempts' => $paid->map(fn (PaymentAttempt $a) => [
                    'id' => $a->id,
                    'provider' => $a->provider,
                    'transaction_reference' => $a->transaction_reference,
                ])->values()->all(),
            ]);
        }

        $decisive = $paid->first() ?? $attempts->last();

        if (! $changed && $decisive->status === $payment->payment_status) {
            return ['status' => $payment->payment_status, 'all_answered' => $allAnswered];
        }

        // The payment row always describes the transaction the money came
        // from — which can be an earlier attempt than the latest one.
        if ($decisive->status === 'payé' && $decisive->transaction_reference !== $payment->transaction_reference) {
            $payment->update([
                'provider' => $decisive->provider,
                'merchant_reference' => $decisive->merchant_reference,
                'transaction_reference' => $decisive->transaction_reference,
                'checkout_url' => $decisive->checkout_url,
            ]);
        }

        $status = $this->statusApplier->apply(
            $payment,
            $decisive->status,
            $decisive->provider_status ?? 'UNKNOWN'
        );

        return ['status' => $status, 'all_answered' => $allAnswered];
    }

    /**
     * Whether the latest activity on this payment (its order being placed,
     * or its latest attempt) is recent enough that it may still be completed.
     */
    public function isInProgress(Order $order): bool
    {
        $latest = $order->payment?->attempts()->reorder()->latest('id')->first();

        return $order->created_at->gt(now()->subMinutes(self::retryLockMinutes()))
            || ($latest && $this->isRecent($latest));
    }

    private function isRecent(PaymentAttempt $attempt): bool
    {
        return $attempt->created_at->gt(now()->subMinutes(self::retryLockMinutes()));
    }

    private function recordAttempt(Payment $payment): void
    {
        if (! $payment->transaction_reference && ! $payment->merchant_reference) {
            return;
        }

        $provider = $this->forPayment($payment)->key();

        // Keyed on the aggregator's own transaction id when there is one: if
        // the aggregator hands back a transaction we already know (its own
        // idempotency), it's the same attempt, updated — never a second row.
        $key = $payment->transaction_reference
            ? ['provider' => $provider, 'transaction_reference' => $payment->transaction_reference]
            : ['provider' => $provider, 'transaction_reference' => null, 'merchant_reference' => $payment->merchant_reference];

        $existing = PaymentAttempt::query()->where($key)->first();

        if ($existing && $existing->payment_id !== $payment->id) {
            // Two payments sharing one aggregator transaction would mean one
            // shopper's money confirming another's order: refuse loudly.
            Log::critical('payment_transaction_reference_collision', [
                'payment_id' => $payment->id,
                'other_payment_id' => $existing->payment_id,
                'provider' => $provider,
                'transaction_reference' => $payment->transaction_reference,
            ]);

            $payment->update([
                'transaction_reference' => null,
                'checkout_url' => null,
                'provider_status' => 'INIT_FAILED',
            ]);

            throw new RuntimeException('Impossible de lancer le paiement. Veuillez réessayer dans quelques instants.');
        }

        $values = [
            'merchant_reference' => $payment->merchant_reference,
            'checkout_url' => $payment->checkout_url,
            'status' => $payment->payment_status,
            'provider_status' => $payment->provider_status,
        ];

        $existing
            ? $existing->update($values)
            : $payment->attempts()->create($key + $values);
    }
}
