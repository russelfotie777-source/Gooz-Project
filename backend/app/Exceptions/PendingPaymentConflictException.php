<?php

namespace App\Exceptions;

use App\Models\Order;
use App\Models\Payment;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;

/**
 * A payment request the shopper can still validate (a prompt on their
 * phone, a payment page they've started) stands in the way of what they
 * asked for: a new checkout replacing that order, or a new prompt to
 * another number.
 *
 * Neither is done behind their back (they could validate both and pay
 * twice) nor refused outright (the prompt may never have arrived, or gone
 * to a wrong number): the frontend asks them, and resends with
 * replace_pending=true once they chose to abandon the earlier request.
 */
class PendingPaymentConflictException extends \Exception
{
    public const CODE = 'pending_payment_in_progress';

    public function __construct(
        public readonly Order $order,
        public readonly Payment $payment,
        public readonly ?Carbon $retryAvailableAt,
    ) {
        parent::__construct("Une demande de paiement est encore active pour votre commande {$order->order_reference}.");
    }

    public function render(): JsonResponse
    {
        return response()->json([
            'message' => $this->getMessage(),
            'code' => self::CODE,
            'pending_payment' => [
                'order_reference' => $this->order->order_reference,
                'amount' => (float) $this->payment->amount,
                'payment_method' => $this->payment->payment_method,
                'provider' => $this->payment->provider,
                'flow' => $this->payment->flow(),
                'payment_phone' => $this->payment->payment_phone,
                'retry_available_at' => $this->retryAvailableAt?->toIso8601String(),
            ],
        ], 409);
    }
}
