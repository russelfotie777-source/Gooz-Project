<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Cache;

/**
 * Singleton: which payment aggregator new online payments go through
 * (see App\Services\Payments\PaymentGatewayManager). Switched from the
 * admin's "Agrégateurs de paiement" page when one has a problem.
 */
class PaymentSetting extends Model
{
    public const DEFAULT_PROVIDER = 'enkap';

    private const CACHE_KEY = 'payment_settings.active_provider';

    protected $fillable = [
        'active_provider',
    ];

    protected static function booted(): void
    {
        static::saved(fn () => Cache::forget(self::CACHE_KEY));
    }

    public static function current(): self
    {
        return static::query()->firstOrCreate([], ['active_provider' => self::DEFAULT_PROVIDER]);
    }

    /**
     * Read on every checkout and by the public /payment-options endpoint —
     * cached so it never costs a database query; the cache is dropped
     * whenever the setting is saved.
     */
    public static function activeProvider(): string
    {
        return Cache::rememberForever(self::CACHE_KEY, fn () => static::current()->active_provider);
    }
}
