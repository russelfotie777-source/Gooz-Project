<?php

namespace App\Console\Commands;

use App\Jobs\SendPushNotificationJob;
use App\Models\Order;
use App\Models\Payment;
use App\Services\Orders\OrderCancellation;
use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * An online order takes its stock when it is placed, before it is paid.
 * One whose payment never went through used to keep that stock forever —
 * unless the same cart happened to check out again or someone cancelled it
 * by hand — so products showed as sold out while nobody had bought them.
 *
 * Counted from its last payment activity (a retry restarts the clock): a
 * few minutes before the deadline the shopper is reminded, with a way to
 * pay; past it, and once its aggregator has confirmed no money arrived,
 * the order is cancelled like any other (stock and coupon given back) and
 * the shopper told. The items are still in their cart (an online order
 * only empties it once paid), ready to order again. The deadline is longer
 * while the payment is still pending with its aggregator than once it
 * failed — see PaymentGatewayManager::unpaidOrderTtlMinutes().
 */
class ExpireUnpaidOrders extends Command
{
    protected $signature = 'orders:expire-unpaid';

    protected $description = 'Reminds, then cancels, online orders whose payment never went through, giving their stock back.';

    public function handle(PaymentGatewayManager $gateways, OrderCancellation $cancellation): int
    {
        $ttls = array_filter([
            PaymentGatewayManager::unpaidOrderTtlMinutes(true),
            PaymentGatewayManager::unpaidOrderTtlMinutes(false),
        ]);

        if ($ttls === []) {
            $this->info('Expiration désactivée (PAYMENT_UNPAID_ORDER_TTL_MINUTES et PAYMENT_FAILED_ORDER_TTL_MINUTES à 0).');

            return self::SUCCESS;
        }

        $reminder = PaymentGatewayManager::expiryReminderMinutes();
        // Nothing can be due for an order younger than this (its last
        // activity is never before it was placed).
        $earliest = max(0, min($ttls) - $reminder);
        $expired = 0;
        $reminded = 0;
        $skipped = 0;

        Order::query()
            ->where('status', 'en_attente')
            ->where('created_at', '<=', now()->subMinutes($earliest))
            ->whereHas('payment', fn ($q) => $q
                ->whereIn('payment_method', Payment::ONLINE_METHODS)
                ->whereIn('payment_status', ['en_attente', 'échoué']))
            ->with('payment', 'user')
            ->chunkById(100, function ($orders) use ($gateways, $cancellation, $reminder, &$expired, &$reminded, &$skipped) {
                foreach ($orders as $order) {
                    try {
                        $expiresAt = $gateways->expiresAt($order);

                        if (! $expiresAt) {
                            continue;
                        }

                        if (now()->gte($expiresAt)) {
                            // Paid after all (now confirmed), or its aggregator
                            // can't tell right now: left alone, retried next run.
                            if (! $gateways->confirmUnpaid($order->payment)) {
                                $skipped++;

                                continue;
                            }

                            if ($cancellation->cancelIfUnpaid(
                                $order,
                                null,
                                'Paiement non reçu dans le délai : commande expirée automatiquement.',
                                'EXPIRED'
                            )) {
                                $expired++;
                                $this->notifyExpired($order);
                            }

                            continue;
                        }

                        if ($reminder > 0 && $this->remindIfDue($order, $expiresAt, $reminder, $gateways)) {
                            $reminded++;
                        }
                    } catch (\Throwable $e) {
                        $skipped++;
                        Log::warning('unpaid_order_expiry_failed', [
                            'order_id' => $order->id,
                            'message' => $e->getMessage(),
                        ]);
                    }
                }
            });

        $this->info("{$expired} commande(s) expirée(s), {$reminded} rappel(s) envoyé(s), {$skipped} laissée(s) en attente.");

        return self::SUCCESS;
    }

    /**
     * Once per payment activity: a retry after the reminder restarts the
     * clock, and earns a new reminder before the new deadline.
     */
    private function remindIfDue(Order $order, $expiresAt, int $reminder, PaymentGatewayManager $gateways): bool
    {
        $remindFrom = $expiresAt->copy()->subMinutes($reminder);
        $lastActivity = $gateways->lastActivityAt($order);

        if (now()->lt($remindFrom)
            || ! $remindFrom->gt($lastActivity) // a deadline too short to be worth a reminder
            || ($order->payment_reminder_sent_at && $order->payment_reminder_sent_at->gte($lastActivity))) {
            return false;
        }

        // Its webhook may just be late: never tell a shopper who has paid
        // that their order is about to be cancelled.
        $gateways->refresh($order->payment);

        if ($order->refresh()->status !== 'en_attente' || $order->payment->refresh()->payment_status === 'payé') {
            return false;
        }

        $order->update(['payment_reminder_sent_at' => now()]);

        if (! $order->user || $order->user->trashed()) {
            return false;
        }

        $minutes = max(1, (int) ceil(abs(now()->diffInSeconds($expiresAt)) / 60));
        $title = 'Paiement en attente — commande '.$order->order_reference;
        $body = "Votre commande sera annulée dans environ {$minutes} min si le paiement n'est pas finalisé. "
            .'Finalisez-le depuis « Mes commandes ».';

        $this->notify($order, $title, $body, 'payment_reminder', ['order_id' => $order->id, 'type' => 'payment_reminder']);

        return true;
    }

    private function notifyExpired(Order $order): void
    {
        if (! $order->user || $order->user->trashed()) {
            return;
        }

        $this->notify(
            $order,
            'Commande '.$order->order_reference.' annulée',
            "Nous n'avons pas reçu le paiement de cette commande à temps. Vos articles sont toujours dans votre panier : vous pouvez commander à nouveau.",
            'order_status',
            ['order_id' => $order->id, 'status' => 'annulée'],
        );
    }

    /** @param  array<string, mixed>  $data */
    private function notify(Order $order, string $title, string $body, string $type, array $data): void
    {
        $order->user->userNotifications()->create([
            'title' => $title,
            'body' => $body,
            'type' => $type,
        ]);

        try {
            SendPushNotificationJob::dispatch($order->user->id, $title, $body, $data);
        } catch (\Throwable $e) {
            Log::error('unpaid_order_push_dispatch_failed', [
                'order_id' => $order->id,
                'type' => $type,
                'message' => $e->getMessage(),
            ]);
        }
    }
}
