<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One transaction started with an aggregator for a payment (the first try
 * and every retry). The payment row mirrors the latest one; these rows keep
 * the earlier ones reachable so money arriving for any of them is seen.
 */
class PaymentAttempt extends Model
{
    protected $fillable = [
        'payment_id',
        'provider',
        'merchant_reference',
        'transaction_reference',
        'checkout_url',
        'status',
        'provider_status',
    ];

    public function payment(): BelongsTo
    {
        return $this->belongsTo(Payment::class);
    }
}
