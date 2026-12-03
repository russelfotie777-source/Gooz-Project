<?php

namespace App\Services\Payments;

use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentAttempt;
use App\Models\PaymentIncident;
use App\Models\PaymentSetting;
use App\Exceptions\PendingPaymentConflictException;
use App\Support\MobileMoneyNumber;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Carbon;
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
    /**
     * How long startAttempt() holds a payment's lock at most. Longer than
     * its worst case — re-checking a pending attempt, a token request, the
     * call itself and its retry on a stale token, 25s each at most (the
     * clients' timeouts) — so the lock can't expire mid-way and let a second
     * transaction start beside the first.
     */
    private const ATTEMPT_LOCK_SECONDS = 150;

    /**
     * An attempt whose start timed out (UNCONFIRMED: we never learnt if the
     * aggregator created it) and that no callback ever claimed counts as
     * unpaid after this long — well past any prompt's lifetime.
     */
    private const UNCONFIRMED_GRACE_MINUTES = 30;

    /**
     * Payments created before several aggregators existed have no provider:
     * they all went through Enkap.
     */
    private const LEGACY_PROVIDER = 'enkap';

    /** @var array<string, PaymentGateway> keyed by PaymentGateway::key(), in the admin's order */
    private readonly array $gateways;

    /**
     * @param  iterable<PaymentGateway>  $gateways  every aggregator the app can
     *                                              use — tagged "payment.gateways"
     *                                              in AppServiceProvider. Adding
     *                                              one is a class + a tag.
     */
    public function __construct(
        private readonly PaymentStatusApplier $statusApplier,
        iterable $gateways,
    ) {
        $byKey = [];

        foreach ($gateways as $gateway) {
            $byKey[$gateway->key()] = $gateway;
        }

        if ($byKey === []) {
            throw new InvalidArgumentException('No payment gateway registered.');
        }

        $this->gateways = $byKey;
    }

    /** @return array<string, PaymentGateway> keyed by PaymentGateway::key() */
    public function all(): array
    {
        return $this->gateways;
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
        return $this->gateways[PaymentSetting::activeProvider()] ?? $this->fallback();
    }

    public function forPayment(Payment $payment): PaymentGateway
    {
        return $this->gateways[$payment->provider ?? self::LEGACY_PROVIDER] ?? $this->fallback();
    }

    /** The default aggregator, else the first registered. */
    private function fallback(): PaymentGateway
    {
        return $this->gateways[PaymentSetting::DEFAULT_PROVIDER] ?? reset($this->gateways);
    }

    /** See config/services.php "payments.retry_lock_minutes". */
    public static function retryLockMinutes(): int
    {
        return max(0, (int) config('services.payments.retry_lock_minutes', 5));
    }

    /**
     * How long an unpaid online order lives after its last payment activity
     * (config/services.php "payments"): longer while a payment is still
     * pending with its aggregator (a payment page left open, a card
     * verification, a shopper topping up their wallet), shorter once it has
     * failed or never started. Never shorter than the retry lock: an order
     * can't expire while its payment still counts as in progress. 0 = never.
     */
    public static function unpaidOrderTtlMinutes(bool $stillPending = true): int
    {
        $ttl = $stillPending
            ? (int) config('services.payments.unpaid_order_ttl_minutes', 45)
            : (int) config('services.payments.failed_order_ttl_minutes', 20);

        return $ttl <= 0 ? 0 : max($ttl, self::retryLockMinutes());
    }

    /** Minutes before expiry the shopper is reminded to pay (0 = no reminder). */
    public static function expiryReminderMinutes(): int
    {
        return max(0, (int) config('services.payments.expiry_reminder_minutes', 10));
    }

    /**
     * When this unpaid online order expires (null: never), counted from its
     * last payment activity — see unpaidOrderTtlMinutes().
     */
    public function expiresAt(Order $order): ?Carbon
    {
        $stillPending = (bool) $order->payment?->attempts()->where('status', 'en_attente')->exists();
        $ttl = self::unpaidOrderTtlMinutes($stillPending);

        return $ttl === 0 ? null : $this->lastActivityAt($order)->copy()->addMinutes($ttl);
    }

    private static function attemptLock(Payment $payment): Lock
    {
        return Cache::lock('payment-attempt:'.$payment->id, self::ATTEMPT_LOCK_SECONDS);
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
     *    A prompt to ANOTHER number is the exception: the shopper may have
     *    typed a wrong one. Sent only once they've been told the first one
     *    can still be validated and chose to go ahead ($replaceLiveRequest,
     *    see PendingPaymentConflictException).
     * 4. Every transaction started is recorded as a PaymentAttempt, so money
     *    that arrives later for an earlier attempt is still matched — even
     *    one whose start timed out (UNCONFIRMED, see
     *    PaymentOutcomeUnknownException).
     *
     * @throws PaymentUserException with a message the shopper can read
     * @throws PendingPaymentConflictException the shopper must choose first
     * @throws RuntimeException technical, not for the shopper
     */
    public function startAttempt(Order $order, Payment $payment, PaymentGateway $gateway, ?string $paymentPhone = null, bool $replaceLiveRequest = false): void
    {
        $lock = self::attemptLock($payment);

        try {
            $lock->block(15);
        } catch (LockTimeoutException) {
            throw new PaymentUserException('Un paiement est déjà en cours de lancement pour cette commande. Patientez quelques secondes.');
        }

        try {
            $payment->refresh();
            $order->refresh();

            if ($order->status === 'annulée') {
                throw new PaymentUserException('Cette commande a été annulée et ne peut plus être payée.');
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

                    // The same number: the prompt may be on that very phone.
                    if (! $paymentPhone || MobileMoneyNumber::same($paymentPhone, $payment->payment_phone)) {
                        $minutes = max(1, (int) ceil(abs(now()->diffInSeconds($this->retryAvailableAtFor($latest))) / 60));

                        throw new PaymentUserException(
                            'Une demande de paiement est déjà active sur ce numéro. Validez-la sur votre téléphone avec votre code secret, '
                            ."ou réessayez dans {$minutes} min si vous ne l'avez pas reçue."
                        );
                    }

                    if (! $replaceLiveRequest) {
                        throw new PendingPaymentConflictException($order, $payment, $this->retryAvailableAtFor($latest));
                    }

                    Log::info('payment_live_request_replaced', [
                        'payment_id' => $payment->id,
                        'replaced_attempt_id' => $latest->id,
                    ]);
                }
            }

            if ($paymentPhone) {
                $payment->payment_phone = $paymentPhone;
            }

            try {
                $gateway->initiate($order, $payment);
            } catch (PaymentOutcomeUnknownException $e) {
                $this->recordUnconfirmedAttempt($payment, $e);

                throw $e;
            }

            $this->recordAttempt($payment);
        } finally {
            $lock->release();
        }
    }

    /**
     * The aggregator may have created this transaction (its answer never
     * came back): tracked under the reference we sent, as pending, so a
     * callback for it is still matched and no second prompt goes to the
     * same phone right away. See UNCONFIRMED_GRACE_MINUTES.
     */
    private function recordUnconfirmedAttempt(Payment $payment, PaymentOutcomeUnknownException $e): void
    {
        $payment->attempts()->create([
            'provider' => $e->provider,
            'merchant_reference' => $e->merchantReference,
            'transaction_reference' => null,
            'checkout_url' => null,
            'status' => 'en_attente',
            'provider_status' => 'UNCONFIRMED',
        ]);

        $payment->update($e->paymentAttributes + [
            'provider' => $e->provider,
            'merchant_reference' => $e->merchantReference,
            'transaction_reference' => null,
            'checkout_url' => null,
            'payment_status' => 'en_attente',
            'provider_status' => 'UNCONFIRMED',
            'provider_response' => ['error' => $e->getMessage()],
        ]);
    }

    /**
     * Attaches the aggregator's transaction to an attempt whose start timed
     * out — once the caller has checked with the aggregator that it is that
     * one (see CampayWebhookController). It can then be re-checked like any
     * other attempt.
     */
    public function attachTransaction(PaymentAttempt $attempt, string $transactionReference): void
    {
        $attempt->update([
            'transaction_reference' => $transactionReference,
            'status' => 'en_attente',
            'provider_status' => 'PENDING',
        ]);

        $payment = $attempt->payment;

        if ($payment->merchant_reference === $attempt->merchant_reference && ! $payment->transaction_reference) {
            $payment->update(['transaction_reference' => $transactionReference]);
        }
    }

    /**
     * The latest attempt of $payment if the shopper can still complete it
     * on their own (a prompt on their phone, a payment page they started)
     * and it is recent enough to count as in progress — null otherwise.
     * Replacing it needs their explicit go-ahead.
     */
    public function liveRequest(Payment $payment): ?PaymentAttempt
    {
        $latest = $payment->attempts()->reorder()->latest('id')->first();

        if (! $latest || $latest->status !== 'en_attente' || ! $this->isRecent($latest) || ! $this->has($latest->provider)) {
            return null;
        }

        return $this->get($latest->provider)->canStillBePaid($latest) ? $latest : null;
    }

    /**
     * When a new prompt to the same number becomes possible: once the
     * latest attempt, still pending, stops counting as in progress. Null
     * when nothing is holding a retry back.
     */
    public function retryAvailableAt(Payment $payment): ?Carbon
    {
        if ($payment->payment_status !== 'en_attente') {
            return null;
        }

        $latest = $payment->attempts()->reorder()->latest('id')->first();

        return $latest && $latest->status === 'en_attente' && $this->isRecent($latest)
            ? $this->retryAvailableAtFor($latest)
            : null;
    }

    private function retryAvailableAtFor(PaymentAttempt $attempt): Carbon
    {
        return $attempt->created_at->copy()->addMinutes(self::retryLockMinutes());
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
     *
     * So does a transaction being started for it at this very moment
     * (startAttempt() holds the payment's lock): what it will become can't
     * be ruled out yet. Holding that lock while checking also keeps a new
     * one from starting in between.
     */
    public function confirmUnpaid(Payment $payment): bool
    {
        $lock = self::attemptLock($payment);

        if (! $lock->get()) {
            return false;
        }

        try {
            ['status' => $status, 'all_answered' => $allAnswered] = $this->reconcile($payment->refresh());
        } finally {
            $lock->release();
        }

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
                // Started but never confirmed (its answer never came back),
                // and long unclaimed by any callback: no money behind it.
                $abandonedUnconfirmed = $attempt->provider_status === 'UNCONFIRMED'
                    && $attempt->created_at->lt(now()->subMinutes(self::UNCONFIRMED_GRACE_MINUTES));

                if (! $abandonedUnconfirmed) {
                    $allAnswered = false;
                }

                continue;
            }

            $result = $this->get($attempt->provider)->fetchStatus($attempt->transaction_reference);

            if ($result === null) {
                $allAnswered = false;

                continue;
            }

            // Money that isn't what this order is owed (another amount,
            // another currency, another transaction): never confirms it —
            // listed for a human to sort out (refund, top-up).
            if (($result['status'] ?? null) === 'payé' && ($mismatch = $this->mismatch($payment, $attempt, $result))) {
                $attempt->update(['status' => 'échoué', 'provider_status' => 'MISMATCH']);
                PaymentIncident::record($payment, PaymentIncident::PAYMENT_MISMATCH, $mismatch + [
                    'attempt_id' => $attempt->id,
                    'provider' => $attempt->provider,
                    'transaction_reference' => $attempt->transaction_reference,
                ]);
                $changed = true;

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
            // Listed in the admin until refunded — see PaymentIncident.
            PaymentIncident::record($payment, PaymentIncident::COLLECTED_MORE_THAN_ONCE, [
                'paid_attempts' => $paid->map(fn (PaymentAttempt $a) => [
                    'id' => $a->id,
                    'provider' => $a->provider,
                    'transaction_reference' => $a->transaction_reference,
                ])->values()->all(),
            ]);
        }

        $decisive = $paid->first() ?? $attempts->last();
        $status = $decisive->status;

        // The latest attempt failed, but an earlier prompt can still be
        // validated (the shopper sent a new one to another number, which
        // was declined): not a failure yet — telling them it failed would
        // be wrong while the first one may still go through.
        if ($status === 'échoué' && $attempts->contains(fn (PaymentAttempt $a) => $a->status === 'en_attente' && $this->isRecent($a))) {
            $status = 'en_attente';
        }

        if (! $changed && $status === $payment->payment_status) {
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
            $status,
            $decisive->provider_status ?? 'UNKNOWN',
            $decisive->transaction_reference,
        );

        return ['status' => $status, 'all_answered' => $allAnswered];
    }

    /**
     * What doesn't match between a transaction an aggregator reports paid and
     * what this payment is owed — null when it all matches. Fields the
     * aggregator doesn't send (Enkap's status call returns the status only)
     * aren't checked; neither is an amount of 0 (some sandboxes report that).
     *
     * @param  array<string, mixed>  $result  PaymentGateway::fetchStatus()
     * @return array<string, mixed>|null
     */
    private function mismatch(Payment $payment, PaymentAttempt $attempt, array $result): ?array
    {
        $amount = $result['amount'] ?? null;

        if (is_numeric($amount) && (float) $amount > 0
            && (int) round((float) $amount) !== (int) round((float) $payment->amount)) {
            return ['reason' => 'amount', 'expected' => (float) $payment->amount, 'received' => (float) $amount];
        }

        $currency = $result['currency'] ?? null;

        if (is_string($currency) && $currency !== '' && strtoupper($currency) !== 'XAF') {
            return ['reason' => 'currency', 'expected' => 'XAF', 'received' => $currency];
        }

        $externalReference = $result['external_reference'] ?? null;

        if (is_string($externalReference) && $externalReference !== '' && $attempt->merchant_reference
            && ! hash_equals($attempt->merchant_reference, $externalReference)) {
            return ['reason' => 'reference', 'expected' => $attempt->merchant_reference, 'received' => $externalReference];
        }

        return null;
    }

    /**
     * Whether the latest activity on this payment (its order being placed,
     * or its latest attempt) is recent enough that it may still be completed.
     */
    public function isInProgress(Order $order): bool
    {
        return $this->lastActivityAt($order)->gt(now()->subMinutes(self::retryLockMinutes()));
    }

    /** When the order was placed, or its latest payment attempt started if later. */
    public function lastActivityAt(Order $order): Carbon
    {
        $latest = $order->payment?->attempts()->reorder()->latest('id')->first();

        return $latest && $latest->created_at->gt($order->created_at)
            ? $latest->created_at
            : $order->created_at;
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

            throw new PaymentUserException('Impossible de lancer le paiement. Veuillez réessayer dans quelques instants.');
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
