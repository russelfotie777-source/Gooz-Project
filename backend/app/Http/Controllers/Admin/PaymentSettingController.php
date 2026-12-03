<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\PaymentAttempt;
use App\Models\PaymentProviderSwitch;
use App\Models\PaymentSetting;
use App\Services\Payments\PaymentGateway;
use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Admin "Agrégateurs de paiement": which aggregator new online payments go
 * through, switchable at any time (e.g. when one is having an outage).
 * Payments already started stay with their own aggregator.
 */
class PaymentSettingController extends Controller
{
    public function __construct(private readonly PaymentGatewayManager $gateways) {}

    public function show(): JsonResponse
    {
        return $this->response();
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'active_provider' => ['required', 'string', Rule::in(array_keys($this->gateways->all()))],
        ]);

        $gateway = $this->gateways->get($validated['active_provider']);

        // Switching to an aggregator without its API keys would break every
        // online payment at once; without its webhook secret, every
        // confirmation it sends would be refused.
        if ($missing = $gateway->missingSettings()) {
            throw ValidationException::withMessages([
                'active_provider' => ["{$gateway->label()} n'est pas entièrement configuré sur le serveur. Manque : ".implode(', ', $missing).'.'],
            ]);
        }

        $setting = PaymentSetting::current();
        $previous = $setting->active_provider;

        if ($previous !== $gateway->key()) {
            $setting->update(['active_provider' => $gateway->key(), 'updated_by' => $request->user()->id]);

            PaymentProviderSwitch::create([
                'from_provider' => $previous,
                'to_provider' => $gateway->key(),
                'user_id' => $request->user()->id,
            ]);

            Log::info('payment_provider_switched', [
                'from' => $previous,
                'provider' => $gateway->key(),
                'by_user_id' => $request->user()->id,
            ]);
        }

        return $this->response();
    }

    /** "Tester la connexion": calls the aggregator's API with the configured keys. */
    public function test(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'provider' => ['required', 'string', Rule::in(array_keys($this->gateways->all()))],
        ]);

        $gateway = $this->gateways->get($validated['provider']);

        if (! $gateway->hasApiCredentials()) {
            return response()->json(['ok' => false, 'message' => 'Clés API non configurées sur le serveur.'], 422);
        }

        try {
            $gateway->checkConnection();
        } catch (\Throwable $e) {
            Log::warning('payment_provider_connection_test_failed', [
                'provider' => $gateway->key(),
                'message' => $e->getMessage(),
            ]);

            return response()->json(['ok' => false, 'message' => "Connexion à {$gateway->label()} impossible : {$e->getMessage()}"], 422);
        }

        return response()->json(['ok' => true, 'message' => "Connexion à {$gateway->label()} réussie."]);
    }

    private function response(): JsonResponse
    {
        $setting = PaymentSetting::current()->load('updater');

        // Payments still waiting on each aggregator (recent pending attempts):
        // switching doesn't move them — they stay followed by the one that
        // started them — but it's worth knowing before switching away.
        $inFlight = PaymentAttempt::query()
            ->where('status', 'en_attente')
            ->where('created_at', '>=', now()->subHours(48))
            ->selectRaw('provider, count(distinct payment_id) as payments')
            ->groupBy('provider')
            ->pluck('payments', 'provider');

        return response()->json(['data' => [
            'active_provider' => $setting->active_provider,
            'updated_at' => $setting->updated_at,
            'updated_by' => $setting->updater?->name,
            'history' => PaymentProviderSwitch::query()
                ->with('user')
                ->latest('id')
                ->limit(10)
                ->get()
                ->map(fn (PaymentProviderSwitch $switch) => [
                    'from_provider' => $switch->from_provider,
                    'to_provider' => $switch->to_provider,
                    'by' => $switch->user?->name,
                    'at' => $switch->created_at,
                ])
                ->all(),
            'providers' => array_values(array_map(fn (PaymentGateway $gateway) => [
                'key' => $gateway->key(),
                'label' => $gateway->label(),
                // Ready to take payments end to end (keys + webhook secret).
                'configured' => $gateway->missingSettings() === [],
                'missing' => $gateway->missingSettings(),
                // Enough to run "Tester la connexion".
                'api_ready' => $gateway->hasApiCredentials(),
                'methods' => $gateway->supportedMethods(),
                'sandbox' => (bool) config("services.{$gateway->key()}.sandbox"),
                'webhook_url' => $gateway->webhookUrl(),
                'pending_payments' => (int) ($inFlight[$gateway->key()] ?? 0),
            ], $this->gateways->all())),
        ]]);
    }
}
