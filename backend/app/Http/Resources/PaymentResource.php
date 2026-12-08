<?php

namespace App\Http\Resources;

use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class PaymentResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'amount' => $this->amount,
            'payment_method' => $this->payment_method,
            'payment_status' => $this->payment_status,
            'transaction_reference' => $this->transaction_reference,
            // The aggregator's hosted payment page (Enkap, Campay card) —
            // the frontend redirects here right after checkout when present.
            'checkout_url' => $this->checkout_url,
            'provider' => $this->provider,
            // "redirect" (hosted page) or "push" (prompt sent to the
            // shopper's phone, Campay mobile money) — see Payment::flow().
            'flow' => $this->flow(),
            'payment_phone' => $this->payment_phone,
            // e.g. "*126# for MTN or #150*50# for ORANGE" — how to find a
            // prompt pushed to the phone that didn't pop up, when the
            // aggregator gives one (Campay does).
            'ussd_code' => $this->flow() === 'push' ? ($this->provider_response['ussd_code'] ?? null) : null,
            // Why the payment couldn't be started (e.g. a non-MTN/Orange
            // number), set by CheckoutController when initiation failed — or
            // that it may have been (UNCONFIRMED: the aggregator's answer
            // never came back, see PaymentOutcomeUnknownException).
            'initiation_error' => in_array($this->provider_status, ['INIT_FAILED', 'UNCONFIRMED'], true)
                ? ($this->provider_response['error'] ?? null)
                : null,
            // When a new prompt to the same number becomes possible (the
            // "Renvoyer" countdown) — null when nothing holds a retry back.
            'retry_available_at' => $this->isOnline()
                ? app(PaymentGatewayManager::class)->retryAvailableAt($this->resource)?->toIso8601String()
                : null,
            // Every transaction started for it — loaded by the admin only.
            'attempts' => $this->whenLoaded('attempts', fn () => $this->attempts->map(fn ($attempt) => [
                'id' => $attempt->id,
                'provider' => $attempt->provider,
                'status' => $attempt->status,
                'provider_status' => $attempt->provider_status,
                'transaction_reference' => $attempt->transaction_reference,
                'merchant_reference' => $attempt->merchant_reference,
                'created_at' => $attempt->created_at,
                'updated_at' => $attempt->updated_at,
            ])->values()),
        ];
    }
}
