<?php

namespace App\Services\Campay;

use App\Models\Order;
use App\Models\Payment;
use App\Services\Payments\PaymentGateway;
use App\Services\Payments\PaymentStatusApplier;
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
        private readonly PaymentStatusApplier $statusApplier,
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

    public function isConfigured(): bool
    {
        return filled(config('services.campay.permanent_token'))
            || (filled(config('services.campay.username')) && filled(config('services.campay.password')));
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

        $response = $this->client->post('/collect/', [
            'amount' => (string) (int) round((float) $payment->amount),
            'currency' => 'XAF',
            'from' => $phone,
            'description' => "Commande {$order->order_reference}",
            'external_reference' => $externalReference,
        ]);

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
        $returnUrl = rtrim(
            config('services.campay.return_url') ?: rtrim(config('app.frontend_url'), '/').'/fr/checkout/retour-paiement',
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
            throw new RuntimeException('Impossible de lancer le paiement par carte. Veuillez réessayer.');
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

    public function refreshStatus(Payment $payment): string
    {
        if (! $payment->transaction_reference) {
            return $payment->payment_status;
        }

        try {
            $response = $this->client->get('/transaction/'.rawurlencode($payment->transaction_reference).'/');
        } catch (RuntimeException $e) {
            Log::warning('campay_status_check_failed', ['payment_id' => $payment->id, 'message' => $e->getMessage()]);

            return $payment->payment_status;
        }

        // A card payment link the shopper hasn't actually used yet has no
        // transaction behind it ("no result") — still pending, not failed.
        if (! $response->successful()) {
            Log::warning('campay_status_check_failed', [
                'payment_id' => $payment->id,
                'status' => $response->status(),
                'body' => $response->body(),
            ]);

            return $payment->payment_status;
        }

        $providerStatus = strtoupper((string) $response->json('status'));
        $mapped = self::STATUS_MAP[$providerStatus] ?? $payment->payment_status;

        return $this->statusApplier->apply($payment, $mapped, $providerStatus ?: 'UNKNOWN');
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

        throw new RuntimeException(
            self::ERROR_MESSAGES[$match[0] ?? ''] ?? 'Impossible de lancer le paiement. Veuillez réessayer dans quelques instants.'
        );
    }

    /**
     * Campay wants the full international number (237 + 9 digits). Shoppers
     * type it every possible way ("6 70 00 00 00", "+237670000000",
     * "00237670000000"); Cameroon mobile numbers are always 9 digits in
     * local form, so the last 9 digits are that number whatever came before.
     */
    public static function internationalPhone(string $phone): string
    {
        $digits = preg_replace('/\D+/', '', $phone);

        return '237'.(strlen($digits) > 9 ? substr($digits, -9) : $digits);
    }
}
