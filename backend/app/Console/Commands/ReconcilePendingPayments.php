<?php

namespace App\Console\Commands;

use App\Models\Payment;
use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * The safety net under webhooks and the shopper's own polling. Campay sends
 * each callback once and never again; Enkap's can fail too; and the
 * checkout stops polling after a few minutes or as soon as the shopper
 * leaves. Without this, a shopper charged after that was never seen as
 * paid: the order stayed "en attente" and was never prepared.
 *
 * Re-reads, with its own aggregator, every attempt still pending of recent
 * online payments — including those of cancelled orders, whose late money
 * must be recorded and listed for a refund (see PaymentStatusApplier).
 */
class ReconcilePendingPayments extends Command
{
    protected $signature = 'payments:reconcile';

    protected $description = 'Re-checks pending online payments with their aggregator, in case a webhook was lost.';

    public function handle(PaymentGatewayManager $gateways): int
    {
        $since = now()->subHours(max(1, (int) config('services.payments.reconcile_window_hours', 48)));
        $checked = 0;
        $failed = 0;

        Payment::query()
            ->whereIn('payment_method', Payment::ONLINE_METHODS)
            ->where('payment_status', '!=', 'remboursé')
            ->where('created_at', '>=', $since)
            ->whereHas('attempts', fn ($q) => $q->where('status', 'en_attente'))
            ->chunkById(100, function ($payments) use ($gateways, &$checked, &$failed) {
                foreach ($payments as $payment) {
                    try {
                        $gateways->refresh($payment);
                        $checked++;
                    } catch (\Throwable $e) {
                        // One payment failing must not stop the others.
                        $failed++;
                        Log::warning('payment_reconcile_failed', [
                            'payment_id' => $payment->id,
                            'message' => $e->getMessage(),
                        ]);
                    }
                }
            });

        $this->info("{$checked} paiement(s) revérifié(s), {$failed} en erreur.");

        return self::SUCCESS;
    }
}
