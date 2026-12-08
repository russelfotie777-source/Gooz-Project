<?php

namespace App\Console\Commands;

use App\Models\PaymentSetting;
use App\Services\Campay\CampayClient;
use App\Services\Campay\CampayGateway;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Is Campay ready to take payments with the keys on this server? Read-only:
 * never starts a payment (see CampayTestPayment for that), never prints a key.
 */
class CampayCheck extends Command
{
    protected $signature = 'campay:check
        {--webhook : Envoie aussi un callback signé au webhook, pour vérifier qu\'il répond et que sa clé est la bonne}
        {--url= : URL publique du webhook à tester (par défaut celle de ce serveur)}';

    protected $description = 'Vérifie la configuration Campay (clés, connexion, webhook) sans lancer aucun paiement.';

    private const KEYS = [
        'CAMPAY_USERNAME' => 'username',
        'CAMPAY_PASSWORD' => 'password',
        'CAMPAY_PERMANENT_TOKEN' => 'permanent_token',
        'CAMPAY_WEBHOOK_KEY' => 'webhook_key',
    ];

    public function handle(CampayClient $client, CampayGateway $gateway): int
    {
        $this->components->twoColumnDetail('Mode', config('services.campay.sandbox')
            ? '<fg=yellow>TEST</> (CAMPAY_SANDBOX=true)'
            : '<fg=red;options=bold>PRODUCTION — argent réel</>');
        $this->components->twoColumnDetail('Serveur Campay', $client->baseUrl());

        $ready = true;

        foreach (self::KEYS as $name => $key) {
            $value = (string) config("services.campay.{$key}");
            $padded = $value !== trim($value);
            $ready = $ready && ! $padded;

            $this->components->twoColumnDetail($name, match (true) {
                $value === '' => '<fg=gray>vide</>',
                $padded => '<fg=red>contient des espaces autour : à recopier</>',
                default => '<fg=green>renseignée</>',
            });
        }

        foreach ($gateway->missingSettings() as $missing) {
            $this->components->error("Manque : {$missing}");
            $ready = false;
        }

        if ($gateway->hasApiCredentials()) {
            $ready = $this->checkConnection($client) && $ready;
        }

        $webhookUrl = $this->option('url') ?: $gateway->webhookUrl();
        $this->components->twoColumnDetail('Webhook à déclarer chez Campay', $webhookUrl);

        if (! str_starts_with($webhookUrl, 'https://')) {
            $this->components->warn('Campay ne peut pas joindre cette adresse. Les paiements seront confirmés par le site et par payments:reconcile, pas par le webhook.');
        }

        if ($this->option('webhook')) {
            $ready = $this->checkWebhook($webhookUrl) && $ready;
        }

        $this->components->twoColumnDetail('Agrégateur actif sur le site', PaymentSetting::activeProvider());

        if (! $ready) {
            $this->components->error('Campay n\'est pas prêt.');

            return self::FAILURE;
        }

        $this->components->info('Campay est prêt.');

        return self::SUCCESS;
    }

    private function checkConnection(CampayClient $client): bool
    {
        try {
            $client->forgetAccessToken();
            $response = $client->get('/balance/');
        } catch (RuntimeException $e) {
            $this->components->error($e->getMessage());
            $this->components->warn('Clés de production : CAMPAY_SANDBOX=false. Clés de démo : CAMPAY_SANDBOX=true.');

            return false;
        }

        if (! $response->successful()) {
            $this->components->error("Campay refuse les clés (HTTP {$response->status()}).");
            $this->components->warn('Clés de production : CAMPAY_SANDBOX=false. Clés de démo : CAMPAY_SANDBOX=true.');

            return false;
        }

        $this->components->twoColumnDetail('Connexion', '<fg=green>acceptée</>');
        $this->components->twoColumnDetail('Solde du compte', ($response->json('total_balance') ?? '?').' '.($response->json('currency') ?? 'XAF'));

        return true;
    }

    /**
     * Sends a callback signed like Campay's, for a transaction that doesn't
     * exist. Harmless: the webhook re-reads every status from Campay. Ours
     * answers 404 with no body (signature accepted, unknown transaction) or
     * 403 (other key); Laravel's own 404 — route not deployed — has a body.
     */
    private function checkWebhook(string $url): bool
    {
        $encode = fn (string $data) => rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
        $unsigned = $encode('{"typ":"JWT","alg":"HS256"}').'.'.$encode(json_encode(['iat' => time(), 'exp' => time() + 60]));
        $signature = $encode(hash_hmac('sha256', $unsigned, (string) config('services.campay.webhook_key'), true));

        try {
            $response = Http::acceptJson()->timeout(15)->post($url, [
                'status' => 'FAILED',
                'reference' => 'campay-check',
                'endpoint' => 'collect',
                'signature' => "{$unsigned}.{$signature}",
            ]);
        } catch (\Throwable $e) {
            $this->components->error('Webhook injoignable : '.$e->getMessage());

            return false;
        }

        $problem = match (true) {
            $response->status() === 404 && $response->body() === '' => null,
            $response->status() === 403 => 'le serveur visé n\'a pas la même CAMPAY_WEBHOOK_KEY.',
            $response->status() === 404 => 'adresse inconnue : cette version du code n\'y est pas déployée, ou l\'URL est fausse.',
            default => "réponse inattendue (HTTP {$response->status()}).",
        };

        if ($problem !== null) {
            $this->components->error("Webhook : {$problem}");

            return false;
        }

        $this->components->twoColumnDetail('Webhook', '<fg=green>joignable, signature acceptée</>');

        return true;
    }
}
