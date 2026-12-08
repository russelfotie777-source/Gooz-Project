<?php

namespace App\Services\Campay;

use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentAttempt;
use App\Services\Payments\PaymentGateway;
use App\Services\Payments\PaymentOutcomeUnknownException;
use App\Services\Payments\PaymentUserException;
use App\Support\MobileMoneyNumber;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Campay as one of the switchable payment aggregators.
 *
 * - Mobile money (MTN / Orange): POST /collect/ — Campay pushes the payment
 *   prompt straight to the shopper's phone, who confirms it with their PIN.
 *   The shopper never leaves the site; the frontend waits on the order's
 *   status (Payment::flow() === "push").
 * - Card: Campay only takes cards on its own hosted payment page
 *   (POST /get_payment_link/ with payment_options=CARD), so card payments
 *   redirect there and come back to the frontend's return page.
 *
 * The status is always re-read from GET /transaction/{reference}/ — the
 * single source of truth — whether triggered by the webhook, the
 * frontend's polling or a retry.
 */
class CampayGateway implements PaymentGateway
{
    private const STATUS_MAP = [
        'PENDING' => 'en_attente',
        'SUCCESSFUL' => 'payé',
        'FAILED' => 'échoué',
    ];

    // Error codes documented by Campay, turned into something a shopper can act on.
    private const ERROR_MESSAGES = [
        'ER101' => 'Numéro de téléphone invalide. Vérifiez le numéro Mobile Money saisi.',
        'ER102' => 'Seuls les numéros MTN Mobile Money et Orange Money sont acceptés.',
        'ER201' => 'Montant invalide pour ce paiement.',
    ];

    public function __construct(
        private readonly CampayClient $client,
    ) {}

    public function key(): string
    {
        return 'campay';
    }

    public function label(): string
    {
        return 'Campay';
    }

    public function supportedMethods(): array
    {
        return ['mobile_money', 'carte'];
    }

    public function flow(string $paymentMethod): string
    {
        return $paymentMethod === 'mobile_money' ? 'push' : 'redirect';
    }

    public function canStillBePaid(PaymentAttempt $attempt): bool
    {
        // A mobile money prompt (no payment page) may sit on the phone until
        // it expires. A card payment link can still be used — unless Campay
        // reported it unopened, nothing behind it (see fetchStatus()).
        return $attempt->checkout_url === null || $attempt->provider_status !== 'NOT_FOUND';
    }

    public function hasApiCredentials(): bool
    {
        return filled(config('services.campay.permanent_token'))
            || (filled(config('services.campay.username')) && filled(config('services.campay.password')));
    }

    public function webhookUrl(): string
    {
        return url('/api/v1/webhooks/campay');
    }

    public function missingSettings(): array
    {
        return array_keys(array_filter([
            'identifiants API (CAMPAY_USERNAME + CAMPAY_PASSWORD, ou CAMPAY_PERMANENT_TOKEN)' => ! $this->hasApiCredentials(),
            // Campay sends each callback once, never again: without the key
            // to verify it, every one is refused (CampayWebhookController).
            'clé webhook (CAMPAY_WEBHOOK_KEY)' => blank(config('services.campay.webhook_key')),
        ]));
    }

    public function checkConnection(): void
    {
        $this->client->forgetAccessToken();

        // Any authenticated, read-only call proves the keys work.
        $response = $this->client->get('/balance/');

        if (! $response->successful()) {
            throw new RuntimeException('Campay a refusé les clés API (HTTP '.$response->status().').');
        }
    }

    public function initiate(Order $order, Payment $payment): void
    {
        // A fresh reference per attempt: Campay treats a repeated
        // external_reference as the same transaction (idempotency), which
        // would make a retry return the dead previous attempt.
        $externalReference = (string) Str::uuid();

        if ($payment->payment_method === 'carte') {
            $this->startCardPayment($order, $payment, $externalReference);
        } else {
            $this->startMobileMoneyPayment($order, $payment, $externalReference);
        }
    }

    private function startMobileMoneyPayment(Order $order, Payment $payment, string $externalReference): void
    {
        $phone = self::internationalPhone($payment->payment_phone ?: $order->shipping_phone);

        try {
            $response = $this->client->post('/collect/', [
                'amount' => (string) (int) round((float) $payment->amount),
                'currency' => 'XAF',
                'from' => $phone,
                'description' => "Commande {$order->order_reference}",
                'external_reference' => $externalReference,
            ]);
        } catch (CampayConnectionException $e) {
            // Sent, but no answer: the prompt may be on the phone already.
            Log::error('campay_collect_outcome_unknown', [
                'order_id' => $order->id,
                'external_reference' => $externalReference,
                'message' => $e->getMessage(),
            ]);

            throw new PaymentOutcomeUnknownException($this->key(), $externalReference, ['payment_phone' => $phone], $e);
        }

        // A server error doesn't say whether Campay created the transaction
        // before failing either.
        if ($response->serverError()) {
            Log::error('campay_collect_outcome_unknown', [
                'order_id' => $order->id,
                'external_reference' => $externalReference,
                'status' => $response->status(),
                'body' => $response->body(),
            ]);

            throw new PaymentOutcomeUnknownException($this->key(), $externalReference, ['payment_phone' => $phone]);
        }

        $data = $this->successfulJson($response, $order, 'collect');

        $payment->update([
            'provider' => $this->key(),
            'payment_phone' => $phone,
            'merchant_reference' => $externalReference,
            'transaction_reference' => $data['reference'],
            'checkout_url' => null,
            // Keeps ussd_code/operator: shown to the shopper while waiting
            // (e.g. "*126#" to find a prompt that didn't pop up).
            'provider_response' => $data,
            // Reset for a retry after a failed attempt — see
            // EnkapPaymentService::createOrder() for why.
            'payment_status' => 'en_attente',
            'provider_status' => 'PENDING',
        ]);
    }

    private function startCardPayment(Order $order, Payment $payment, string $externalReference): void
    {
        // Back to the return page in the shopper's own language.
        $returnUrl = rtrim(
            config('services.campay.return_url')
                ?: rtrim(config('app.frontend_url'), '/').'/'.$order->shopperLocale().'/checkout/retour-paiement',
            '/'
        ).'/'.rawurlencode($order->order_reference);

        $user = $order->user;
        $names = $user ? explode(' ', trim((string) $user->name), 2) : [];

        $response = $this->client->post('/get_payment_link/', array_filter([
            'amount' => (string) (int) round((float) $payment->amount),
            'currency' => 'XAF',
            'description' => "Commande {$order->order_reference}",
            'external_reference' => $externalReference,
            'first_name' => $names[0] ?? null,
            'last_name' => $names[1] ?? null,
            'email' => $user?->email,
            'redirect_url' => $returnUrl,
            'failure_redirect_url' => $returnUrl,
            'payment_options' => 'CARD',
            'payer_can_pay_more' => 'no',
        ], fn ($value) => $value !== null && $value !== ''));

        $data = $this->successfulJson($response, $order, 'payment_link');

        if (empty($data['link'])) {
            throw new PaymentUserException('Impossible de lancer le paiement par carte. Veuillez réessayer.');
        }

        $payment->update([
            'provider' => $this->key(),
            'merchant_reference' => $externalReference,
            'transaction_reference' => $data['reference'] ?? null,
            'checkout_url' => $data['link'],
            'provider_response' => $data,
            'payment_status' => 'en_attente',
            'provider_status' => 'PENDING',
        ]);
    }

    public function fetchStatus(string $transactionReference): ?array
    {
        try {
            $response = $this->client->get('/transaction/'.rawurlencode($transactionReference).'/');
        } catch (RuntimeException $e) {
            Log::warning('campay_status_check_failed', [
                'transaction_reference' => $transactionReference,
                'message' => $e->getMessage(),
            ]);

            return null;
        }

        // Campay doesn't know this transaction: a card payment link nobody
        // has opened yet has nothing behind it ("no result" in Campay's
        // docs). That IS an answer — nobody can have paid on it — unlike an
        // outage: the attempt stays pending (the link may still be used),
        // but the payment can now be ruled unpaid, so its order can be
        // replaced or expire instead of blocking the cart for good.
        if (in_array($response->status(), [400, 404], true)) {
            return ['status' => null, 'provider_status' => 'NOT_FOUND'];
        }

        if (! $response->successful()) {
            Log::warning('campay_status_check_failed', [
                'transaction_reference' => $transactionReference,
                'status' => $response->status(),
                'body' => $response->body(),
            ]);

            return null;
        }

        $providerStatus = strtoupper((string) $response->json('status'));

        return [
            'status' => self::STATUS_MAP[$providerStatus] ?? null,
            'provider_status' => $providerStatus ?: 'UNKNOWN',
            // Checked against what the order is owed before a SUCCESSFUL
            // transaction confirms it (PaymentGatewayManager::mismatch()).
            'amount' => $response->json('amount'),
            'currency' => $response->json('currency'),
            'external_reference' => $response->json('external_reference'),
        ];
    }

    /** @return array<string, mixed> */
    private function successfulJson(Response $response, Order $order, string $operation): array
    {
        $data = $response->json();

        if ($response->successful() && is_array($data) && (isset($data['reference']) || isset($data['link']))) {
            return $data;
        }

        Log::error('campay_'.$operation.'_failed', [
            'order_id' => $order->id,
            'status' => $response->status(),
            'body' => $data ?? $response->body(),
        ]);

        preg_match('/ER\d{3}/', $response->body(), $match);

        throw new PaymentUserException(
            self::ERROR_MESSAGES[$match[0] ?? ''] ?? 'Impossible de lancer le paiement. Veuillez réessayer dans quelques instants.'
        );
    }

    /**
     * Whether Campay's transaction $reference is the one we started under
     * $externalReference — read from Campay itself, never from a callback's
     * own claim. Used to attach a callback to an attempt whose start timed
     * out (we never learnt its reference).
     */
    public function transactionMatches(string $reference, string $externalReference): bool
    {
        try {
            $response = $this->client->get('/transaction/'.rawurlencode($reference).'/');
        } catch (RuntimeException $e) {
            Log::warning('campay_transaction_lookup_failed', ['reference' => $reference, 'message' => $e->getMessage()]);

            return false;
        }

        return $response->successful()
            && hash_equals($externalReference, (string) $response->json('external_reference'));
    }

    /**
     * Campay wants the full international number (237 + 9 digits). Shoppers
     * type it every possible way ("6 70 00 00 00", "+237670000000",
     * "00237670000000") — see MobileMoneyNumber. Anything that isn't a
     * Cameroonian mobile number is refused rather than guessed at: the
     * prompt would go to a stranger.
     *
     * @throws PaymentUserException
     */
    public static function internationalPhone(string $phone): string
    {
        return MobileMoneyNumber::international($phone)
            ?? throw new PaymentUserException(MobileMoneyNumber::INVALID_MESSAGE);
    }
}
