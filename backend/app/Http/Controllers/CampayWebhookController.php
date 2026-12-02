<?php

namespace App\Http\Controllers;

use App\Models\PaymentAttempt;
use App\Services\Campay\CampayWebhookSignature;
use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Log;

class CampayWebhookController extends Controller
{
    public function __construct(private readonly PaymentGatewayManager $gateways) {}

    /**
     * Campay calls the application's callback URL once a transaction is
     * SUCCESSFUL or FAILED — as GET query parameters or a POST JSON body,
     * depending on how the URL is set up in the Campay dashboard, so both
     * are accepted.
     *
     * The `signature` (a JWT signed with the application's webhook key) is
     * verified before anything else. The status in the callback itself is
     * then deliberately not trusted: it's re-read from Campay's API, like
     * Enkap's webhook does (see EnkapPaymentService::refreshStatus).
     *
     * Campay sends each callback only once, never retried — the frontend's
     * own status polling is the safety net if one gets lost.
     */
    public function handle(Request $request): Response
    {
        $key = (string) config('services.campay.webhook_key');

        if (! CampayWebhookSignature::isValid((string) $request->input('signature'), $key)) {
            return response()->noContent(403);
        }

        // Withdrawals/payouts aren't payments the shop receives.
        if ($request->input('endpoint', 'collect') !== 'collect') {
            return response()->noContent();
        }

        $reference = (string) $request->input('reference');
        // Any attempt, not only the payment's latest one: a shopper can
        // still confirm the prompt of an attempt a retry has replaced.
        $payment = $reference === '' ? null : PaymentAttempt::query()
            ->where('provider', 'campay')
            ->where('transaction_reference', $reference)
            ->first()?->payment;

        if (! $payment) {
            Log::warning('campay_webhook_unknown_payment', ['reference' => $reference]);

            return response()->noContent(404);
        }

        try {
            $this->gateways->refresh($payment);
        } catch (\Throwable $e) {
            Log::error('campay_webhook_refresh_failed', [
                'reference' => $reference,
                'message' => $e->getMessage(),
            ]);

            return response()->noContent(500);
        }

        return response()->noContent();
    }
}
