<?php

namespace App\Console\Commands;

use App\Models\Payment;
use App\Models\PaymentAttempt;
use App\Services\Campay\CampayClient;
use App\Services\Campay\CampayConnectionException;
use App\Services\Campay\CampayGateway;
use App\Services\Payments\PaymentGatewayManager;
use App\Support\MobileMoneyNumber;
use Illuminate\Console\Command;
use Illuminate\Support\Sleep;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * One real mobile money payment through Campay, outside any order: does the
 * prompt reach the phone, and does what Campay then reports (status, amount,
 * reference) match what the site checks before confirming an order? With
 * production keys it debits real money, hence the cap and the confirmation.
 */
class CampayTestPayment extends Command
{
    protected $signature = 'campay:test-payment
        {phone : Numéro Mobile Money à débiter (MTN ou Orange)}
        {--amount=100 : Montant en FCFA, 500 au maximum}
        {--wait=180 : Secondes d\'attente de la validation sur le téléphone}';

    protected $description = 'Lance un petit paiement Mobile Money réel via Campay et contrôle ce que Campay renvoie.';

    private const MAX_AMOUNT = 500;

    private const POLL_SECONDS = 5;

    public function handle(CampayClient $client, CampayGateway $gateway, PaymentGatewayManager $gateways): int
    {
        $phone = MobileMoneyNumber::international($this->argument('phone'));
        $amount = filter_var($this->option('amount'), FILTER_VALIDATE_INT);

        if ($phone === null) {
            $this->components->error(MobileMoneyNumber::INVALID_MESSAGE);

            return self::FAILURE;
        }

        if ($amount === false || $amount < 1 || $amount > self::MAX_AMOUNT) {
            $this->components->error('Le montant doit être un nombre entier entre 1 et '.self::MAX_AMOUNT.' FCFA.');

            return self::FAILURE;
        }

        if (! $gateway->hasApiCredentials()) {
            $this->components->error('Clés Campay manquantes : lancez d\'abord campay:check.');

            return self::FAILURE;
        }

        // Never without someone saying yes: declined by default, so also
        // refused when run non-interactively.
        $live = ! config('services.campay.sandbox');
        $question = $live
            ? "PRODUCTION : débiter {$amount} FCFA RÉELS du +{$phone} ?"
            : "Mode test : envoyer une demande de {$amount} FCFA au +{$phone} ?";

        if (! $this->confirm($question, false)) {
            $this->components->warn('Annulé, rien n\'a été envoyé.');

            return self::FAILURE;
        }

        $externalReference = (string) Str::uuid();

        try {
            $response = $client->post('/collect/', [
                'amount' => (string) $amount,
                'currency' => 'XAF',
                'from' => $phone,
                'description' => 'Test de paiement',
                'external_reference' => $externalReference,
            ]);
        } catch (CampayConnectionException $e) {
            $this->components->error($e->getMessage());
            $this->components->warn("La demande est peut-être partie. Vérifiez le téléphone et le tableau de bord Campay (référence {$externalReference}) avant de recommencer.");

            return self::FAILURE;
        } catch (RuntimeException $e) {
            $this->components->error($e->getMessage());

            return self::FAILURE;
        }

        $reference = $response->json('reference');

        if (! $response->successful() || ! is_string($reference) || $reference === '') {
            $this->components->error("Campay a refusé la demande (HTTP {$response->status()}) : ".$response->body());

            if ($response->serverError()) {
                $this->components->warn("Elle est peut-être partie quand même : vérifiez le tableau de bord Campay (référence {$externalReference}) avant de recommencer.");
            }

            return self::FAILURE;
        }

        $this->components->info("Demande envoyée (référence {$reference}). Validez-la sur le téléphone avec le code secret.");

        $result = $this->waitForOutcome($gateway, $reference);
        $status = $result['status'] ?? null;

        $this->components->twoColumnDetail('Statut Campay', $result['provider_status'] ?? 'aucune réponse');
        $this->showTransaction($client, $reference);

        if ($status !== 'payé') {
            $this->components->error($status === 'échoué'
                ? 'Paiement refusé ou annulé.'
                : "Toujours pas de réponse définitive. Le paiement peut encore aboutir : vérifiez la référence {$reference} dans le tableau de bord Campay.");

            return self::FAILURE;
        }

        // The very check that decides whether an order gets confirmed.
        $mismatch = $gateways->mismatch(
            new Payment(['amount' => $amount]),
            new PaymentAttempt(['merchant_reference' => $externalReference]),
            $result,
        );

        if ($mismatch !== null) {
            $this->components->error("Paiement reçu, mais le site l'aurait refusé ({$mismatch['reason']}) : attendu {$mismatch['expected']}, reçu {$mismatch['received']}. N'activez pas Campay avant d'avoir corrigé ce point.");

            return self::FAILURE;
        }

        $this->components->info('Paiement reçu et conforme : le site aurait confirmé la commande.');

        return self::SUCCESS;
    }

    /** @return array<string, mixed>|null */
    private function waitForOutcome(CampayGateway $gateway, string $reference): ?array
    {
        $checks = max(1, intdiv((int) $this->option('wait'), self::POLL_SECONDS));
        $result = null;

        for ($i = 0; $i < $checks; $i++) {
            Sleep::for(self::POLL_SECONDS)->seconds();
            $result = $gateway->fetchStatus($reference) ?? $result;

            if (in_array($result['status'] ?? null, ['payé', 'échoué'], true)) {
                break;
            }
        }

        return $result;
    }

    /** Campay's own fields, for the record (fees, operator, refusal reason). */
    private function showTransaction(CampayClient $client, string $reference): void
    {
        try {
            $response = $client->get('/transaction/'.rawurlencode($reference).'/');
        } catch (RuntimeException) {
            return;
        }

        foreach (['amount', 'app_amount', 'currency', 'operator', 'operator_reference', 'external_reference', 'reason'] as $field) {
            $value = $response->json($field);

            if (is_scalar($value) && (string) $value !== '') {
                $this->components->twoColumnDetail($field, (string) $value);
            }
        }
    }
}
