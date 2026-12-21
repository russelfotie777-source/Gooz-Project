<?php

namespace App\Models;

use App\Services\StaffAlerts;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Log;

/**
 * A payment that needs someone to act — in practice, a refund. Recorded by
 * the payment flow itself (PaymentGatewayManager, PaymentStatusApplier,
 * OrderCancellation) and listed in the admin until marked handled.
 */
class PaymentIncident extends Model
{
    /** The shopper's money was collected by more than one attempt: refund the extra. */
    public const COLLECTED_MORE_THAN_ONCE = 'collected_more_than_once';

    /** Money arrived for an order already cancelled: refund it, or reinstate the order. */
    public const PAID_CANCELLED_ORDER = 'paid_cancelled_order';

    /** An order already paid was cancelled: refund it. */
    public const CANCELLED_PAID_ORDER = 'cancelled_paid_order';

    /** Money received that isn't what the order is owed (amount, currency, transaction): not confirmed — check, then refund or ask for the rest. */
    public const PAYMENT_MISMATCH = 'payment_mismatch';

    public const LABELS = [
        self::COLLECTED_MORE_THAN_ONCE => 'Encaissé plusieurs fois — rembourser le surplus',
        self::PAID_CANCELLED_ORDER => 'Payé après annulation — rembourser',
        self::CANCELLED_PAID_ORDER => 'Commande payée puis annulée — rembourser',
        self::PAYMENT_MISMATCH => 'Paiement non conforme (montant ou référence) — vérifier puis rembourser',
    ];

    /**
     * Log line written with each incident: the names (and levels) they had
     * before incidents were recorded, so existing log searches and alerts
     * keep matching. "critical" is what an alerting channel picks up.
     */
    private const LOG = [
        self::COLLECTED_MORE_THAN_ONCE => ['critical', 'payment_collected_more_than_once'],
        self::PAID_CANCELLED_ORDER => ['critical', 'payment_received_for_cancelled_order'],
        // A staff member cancelled it knowingly: listed for the refund, no alarm.
        self::CANCELLED_PAID_ORDER => ['warning', 'cancelled_order_was_paid_refund_needed'],
        self::PAYMENT_MISMATCH => ['critical', 'payment_mismatch'],
    ];

    protected $fillable = [
        'payment_id',
        'order_id',
        'type',
        'amount',
        'details',
        'resolved_at',
        'resolved_by',
        'resolution_note',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'details' => 'array',
            'resolved_at' => 'datetime',
        ];
    }

    public function payment(): BelongsTo
    {
        return $this->belongsTo(Payment::class);
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function resolver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'resolved_by')->withTrashed();
    }

    /** @param  Builder<self>  $query */
    public function scopeOpen(Builder $query): void
    {
        $query->whereNull('resolved_at');
    }

    /**
     * Records (or, if more money arrived since, reopens) the incident and
     * writes its log line (see LOG), so an alerting channel on "critical"
     * (LOG_STACK=…,slack) still fires. Never lets a failure to record it
     * break the payment flow that called it: the log line is still written.
     *
     * @param  array<string, mixed>  $details
     */
    public static function record(Payment $payment, string $type, array $details = []): void
    {
        [$level, $message] = self::LOG[$type] ?? ['critical', 'payment_incident_'.$type];

        Log::$level($message, [
            'payment_id' => $payment->id,
            'order_id' => $payment->order_id,
            'amount' => $payment->amount,
        ] + $details);

        try {
            $incident = static::query()->updateOrCreate(
                ['payment_id' => $payment->id, 'type' => $type],
                [
                    'order_id' => $payment->order_id,
                    'amount' => $payment->amount,
                    'details' => $details,
                    'resolved_at' => null,
                    'resolved_by' => null,
                    'resolution_note' => null,
                ]
            );

            // New ones only: a re-check recording the same incident again
            // shouldn't ring the admin team a second time.
            if ($incident->wasRecentlyCreated) {
                StaffAlerts::send(
                    StaffAlerts::PAYMENT_INCIDENT,
                    'Incident de paiement à traiter',
                    implode(' · ', array_filter([
                        $details['order_reference'] ?? null,
                        StaffAlerts::amount($payment->amount),
                        self::LABELS[$type] ?? $type,
                    ])),
                    '/dashboard/incidents-paiement'
                );
            }
        } catch (\Throwable $e) {
            Log::error('payment_incident_record_failed', [
                'payment_id' => $payment->id,
                'type' => $type,
                'message' => $e->getMessage(),
            ]);
        }
    }
}
