<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One switch of the active payment aggregator, from the admin — its history. */
class PaymentProviderSwitch extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = [
        'from_provider',
        'to_provider',
        'user_id',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class)->withTrashed();
    }
}
