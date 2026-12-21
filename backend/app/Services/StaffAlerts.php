<?php

namespace App\Services;

use App\Http\Controllers\Admin\StatsController;
use App\Jobs\SendStaffPushJob;
use App\Models\AdminNotification;
use App\Models\Order;
use App\Models\ProductVariant;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Alerts the admin team about something that needs attention: a new order,
 * a review to moderate, a customer ticket, a payment incident, a product
 * running out. Each staff member allowed to act on it gets a row in their
 * notification bell (admin_notifications) and a push on every admin browser
 * they enabled desktop notifications on (SendStaffPushJob), shown by the
 * OS even when the admin isn't open.
 *
 * Never throws: an alert is a side effect, it must not fail the checkout,
 * review or payment that triggered it. Sent only once the surrounding
 * transaction (if any) has committed, so a rolled-back order never alerts.
 */
class StaffAlerts
{
    public const ORDER = 'order';

    public const REVIEW = 'review';

    public const TICKET = 'ticket';

    public const PAYMENT_INCIDENT = 'payment_incident';

    public const LOW_STOCK = 'low_stock';

    /** Who gets each kind of alert: whoever can act on it in the admin. */
    private const PERMISSIONS = [
        self::ORDER => 'manage-orders',
        self::REVIEW => 'moderate-reviews',
        self::TICKET => 'manage-users',
        self::PAYMENT_INCIDENT => 'manage-orders',
        self::LOW_STOCK => 'manage-products',
    ];

    public static function send(string $type, string $title, string $body, ?string $link = null): void
    {
        try {
            DB::afterCommit(function () use ($type, $title, $body, $link) {
                try {
                    self::deliver($type, $title, $body, $link);
                } catch (Throwable $e) {
                    Log::error('staff_alert_failed', ['type' => $type, 'error' => $e->getMessage()]);
                }
            });
        } catch (Throwable $e) {
            Log::error('staff_alert_failed', ['type' => $type, 'error' => $e->getMessage()]);
        }
    }

    /** @return list<int> */
    public static function recipientIds(string $type): array
    {
        $permission = self::PERMISSIONS[$type] ?? null;

        return User::query()
            ->whereIn('role', User::STAFF_ROLES)
            ->where('is_active', true)
            ->whereNotIn('status', ['blocked', 'silently_blocked'])
            ->get()
            ->filter(fn (User $user) => $permission === null || $user->hasPermission($permission))
            ->pluck('id')
            ->values()
            ->all();
    }

    private static function deliver(string $type, string $title, string $body, ?string $link): void
    {
        $userIds = self::recipientIds($type);

        if ($userIds === []) {
            return;
        }

        $now = now();
        AdminNotification::insert(array_map(fn (int $userId) => [
            'user_id' => $userId,
            'type' => $type,
            'title' => $title,
            'body' => $body,
            'link' => $link,
            'created_at' => $now,
            'updated_at' => $now,
        ], $userIds));

        SendStaffPushJob::dispatch($userIds, $type, $title, $body, $link);
    }

    private const PAYMENT_LABELS = [
        'espèces' => 'paiement à la livraison',
        'mobile_money' => 'Mobile Money',
        'carte' => 'carte bancaire',
        'paypal' => 'PayPal',
    ];

    /**
     * A new order to prepare: a cash order as soon as it is placed, an
     * online one once its payment is confirmed (before that it may never be
     * paid, and expires on its own).
     */
    public static function orderToPrepare(Order $order): void
    {
        $order->loadMissing(['user', 'payment']);
        $method = self::PAYMENT_LABELS[$order->payment?->payment_method] ?? $order->payment?->payment_method;

        self::send(
            self::ORDER,
            $order->payment?->payment_status === 'payé' ? 'Nouvelle commande payée' : 'Nouvelle commande',
            trim(implode(' · ', array_filter([
                $order->order_reference,
                self::amount($order->total_amount),
                $method,
                $order->user?->name,
            ]))),
            "/dashboard/commandes/{$order->id}"
        );
    }

    /**
     * After an order took stock: one alert per variant that just went down
     * to the low-stock threshold (the admin "Alertes de stock" list) or just
     * ran out, not on every later order while it stays low.
     */
    public static function stockAfterOrder(Order $order): void
    {
        try {
            $threshold = StatsController::LOW_STOCK_THRESHOLD;
            $ordered = $order->items()->get(['product_variant_id', 'quantity'])
                ->whereNotNull('product_variant_id')
                ->groupBy('product_variant_id')
                ->map(fn ($items) => (int) $items->sum('quantity'));

            if ($ordered->isEmpty()) {
                return;
            }

            $variants = ProductVariant::query()
                ->with('product:id,name')
                ->whereIn('id', $ordered->keys())
                ->withSum('stocks as available', DB::raw('quantity_available - quantity_reserved'))
                ->get();

            foreach ($variants as $variant) {
                $after = (int) $variant->available;
                $before = $after + $ordered[$variant->id];

                $wentLow = $before > $threshold && $after <= $threshold;
                $ranOut = $before > 0 && $after <= 0;
                if (! $wentLow && ! $ranOut) {
                    continue;
                }

                $label = trim(($variant->product?->name ?? 'Produit').($variant->name ? ' — '.$variant->name : ''));
                self::send(
                    self::LOW_STOCK,
                    $after <= 0 ? 'Rupture de stock' : 'Stock bas',
                    $after <= 0 ? "{$label} : plus aucune unité disponible." : "{$label} : plus que {$after} unité(s) disponible(s).",
                    '/dashboard/alertes-stock'
                );
            }
        } catch (Throwable $e) {
            Log::error('staff_alert_failed', ['type' => self::LOW_STOCK, 'error' => $e->getMessage()]);
        }
    }

    /** "45 000 FCFA" */
    public static function amount(int|float|string|null $value): string
    {
        return number_format((float) $value, 0, ',', ' ').' FCFA';
    }
}
