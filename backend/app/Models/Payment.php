<?php

namespace App\Models;

use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Payment extends Model
{
    /** Methods paid online through a payment aggregator (the others are settled offline). */
    public const ONLINE_METHODS = ['mobile_money', 'carte'];

    protected $fillable = [
        'order_id',
        'amount',
        'payment_method',
        'provider',
        'payment_phone',
        'merchant_reference',
        'payment_status',
        'transaction_reference',
        'checkout_url',
        'provider_status',
        'provider_response',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'provider_response' => 'array',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** Every transaction started with an aggregator for this payment, oldest first. */
    public function attempts(): HasMany
    {
        return $this->hasMany(PaymentAttempt::class)->orderBy('id');
    }

    public function isOnline(): bool
    {
        return in_array($this->payment_method, self::ONLINE_METHODS, true);
    }

    /**
     * How the shopper completes this payment, for the frontend:
     * "redirect" — on the aggregator's own page (Enkap, Campay card);
     * "push" — by confirming the prompt sent straight to their phone, never
     * leaving the site (Campay mobile money). Null for offline payments.
     */
    public function flow(): ?string
    {
        if (! $this->isOnline()) {
            return null;
        }

        return app(PaymentGatewayManager::class)->forPayment($this)->flow($this->payment_method);
    }
}
