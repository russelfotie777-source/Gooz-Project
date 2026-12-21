<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DeviceToken extends Model
{
    use HasFactory;

    /** Customer notifications (order status, price drops...). */
    public const APP_STOREFRONT = 'storefront';

    /** Staff alerts from the admin panel (see StaffAlerts). */
    public const APP_ADMIN = 'admin';

    protected $fillable = [
        'user_id',
        'token',
        'platform',
        'app',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
