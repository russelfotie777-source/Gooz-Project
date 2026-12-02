<?php

namespace App\Http\Resources;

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
            // Campay prompt that didn't pop up on the phone.
            'ussd_code' => $this->provider === 'campay' ? ($this->provider_response['ussd_code'] ?? null) : null,
            // Why the payment couldn't be started (e.g. a non-MTN/Orange
            // number), set by CheckoutController when initiation failed.
            'initiation_error' => $this->provider_status === 'INIT_FAILED' ? ($this->provider_response['error'] ?? null) : null,
        ];
    }
}
