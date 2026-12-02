<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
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
        // online payment at once.
        if (! $gateway->isConfigured()) {
            throw ValidationException::withMessages([
                'active_provider' => ["Les clés API de {$gateway->label()} ne sont pas encore configurées sur le serveur."],
            ]);
        }

        PaymentSetting::current()->update(['active_provider' => $gateway->key()]);

        Log::info('payment_provider_switched', [
            'provider' => $gateway->key(),
            'by_user_id' => $request->user()->id,
        ]);

        return $this->response();
    }

    /** "Tester la connexion": calls the aggregator's API with the configured keys. */
    public function test(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'provider' => ['required', 'string', Rule::in(array_keys($this->gateways->all()))],
        ]);

        $gateway = $this->gateways->get($validated['provider']);

        if (! $gateway->isConfigured()) {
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
        $setting = PaymentSetting::current();

        return response()->json(['data' => [
            'active_provider' => $setting->active_provider,
            'updated_at' => $setting->updated_at,
            'providers' => array_values(array_map(fn (PaymentGateway $gateway) => [
                'key' => $gateway->key(),
                'label' => $gateway->label(),
                'configured' => $gateway->isConfigured(),
                'methods' => $gateway->supportedMethods(),
                'sandbox' => (bool) config("services.{$gateway->key()}.sandbox"),
            ], $this->gateways->all())),
        ]]);
    }
}
