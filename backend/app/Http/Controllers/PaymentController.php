<?php

namespace App\Http\Controllers;

use App\Http\Resources\OrderResource;
use App\Models\Order;
use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use RuntimeException;

class PaymentController extends Controller
{
    public function __construct(private readonly PaymentGatewayManager $gateways) {}

    /**
     * Single entry point for every case the frontend needs after an online
     * checkout: the customer returning from an aggregator's payment page or
     * waiting on the prompt pushed to their phone (re-check the
     * authoritative status), a checkout whose initial payment creation
     * failed (no transaction_reference yet), and a shopper retrying an order
     * whose payment already came back "échoué" — a dead transaction can't be
     * rechecked back to life, so that case also starts a fresh payment
     * rather than a status re-check.
     *
     * `force` (from a "Payer maintenant"/retry click, not the automatic
     * polling) always starts a fresh payment too, even while still
     * "en_attente": Enkap's hosted payment UI session can expire or get
     * abandoned well before the transaction itself is marked "échoué", and
     * a Campay phone prompt the shopper missed has to be sent again. The
     * automatic poll never passes force, so an actually in-progress payment
     * isn't interrupted by a new transaction every few seconds.
     *
     * Status checks go back to the aggregator that handled the payment;
     * a fresh payment goes through the CURRENTLY active one — after the
     * admin switches aggregators because one is down, retries land on the
     * working one.
     *
     * `payment_phone` (optional) lets a Campay mobile money retry go to a
     * different number than the first attempt.
     */
    public function refresh(Request $request, string $reference): OrderResource
    {
        $validated = $request->validate([
            'payment_phone' => ['nullable', 'string', 'regex:/^\+?[0-9]{8,15}$/'],
        ]);

        $order = Order::findByAnyReference($reference);

        abort_if(! $order, 404);
        abort_if($order->user_id !== $request->user()->id && ! $request->user()->isAdmin(), 403);

        $order->load('payment');
        $payment = $order->payment;

        if (! $payment || ! $payment->isOnline()) {
            throw ValidationException::withMessages([
                'payment' => ['Cette commande ne fait pas l\'objet d\'un paiement en ligne.'],
            ]);
        }

        $force = $request->boolean('force') && $payment->payment_status !== 'payé';

        try {
            if (! $payment->transaction_reference || $payment->payment_status === 'échoué' || $force) {
                $gateway = $this->gateways->active();

                if (! in_array($payment->payment_method, $gateway->supportedMethods(), true)) {
                    throw new RuntimeException('Ce moyen de paiement est momentanément indisponible. Veuillez réessayer plus tard ou contacter le service client.');
                }

                if (! empty($validated['payment_phone'])) {
                    $payment->payment_phone = $validated['payment_phone'];
                }

                $gateway->initiate($order, $payment);
            } else {
                $this->gateways->forPayment($payment)->refreshStatus($payment);
            }
        } catch (RuntimeException $e) {
            throw ValidationException::withMessages([
                'payment' => [$e->getMessage()],
            ]);
        }

        // refresh(): a confirmed payment also changed the order's own status
        // (PaymentStatusApplier works on a freshly locked copy of the order).
        return new OrderResource($order->refresh()->load(['items.product.brand', 'items.variant', 'payment', 'warehouse']));
    }
}
