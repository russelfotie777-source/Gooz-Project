<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Order\UpdateOrderStatusRequest;
use App\Http\Resources\OrderResource;
use App\Models\Order;
use App\Services\Orders\OrderCancellation;
use App\Services\Payments\PaymentGatewayManager;
use App\Services\PushNotificationService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

class OrderController extends Controller
{
    // en_préparation/en_attente read fine with the underscore in code, not
    // in a sentence a customer reads — this is purely presentational.
    private const STATUS_LABELS = [
        'en_attente' => 'en attente',
        'confirmée' => 'confirmée',
        'en_préparation' => 'en préparation',
        'expédiée' => 'expédiée',
        'livrée' => 'livrée',
        'annulée' => 'annulée',
    ];

    /**
     * Statuses that mean the order is being fulfilled: never for an online
     * order whose payment isn't confirmed (it would be shipped unpaid).
     */
    private const FULFILMENT_STATUSES = ['confirmée', 'en_préparation', 'expédiée', 'livrée'];

    public function __construct(
        private readonly PushNotificationService $pushNotifications,
        private readonly OrderCancellation $orderCancellation,
        private readonly PaymentGatewayManager $gateways,
    ) {}

    public function index(Request $request): AnonymousResourceCollection
    {
        $orders = Order::query()
            ->with(['user', 'items.product', 'payment', 'delivery', 'warehouse'])
            ->when($request->query('status'), fn ($q, $status) => $q->where('status', $status))
            ->when($request->query('user_id'), fn ($q, $userId) => $q->where('user_id', $userId))
            ->when($request->query('q'), fn ($q, $search) => $q->where(function ($query) use ($search) {
                $query->where('order_reference', 'like', "%{$search}%")
                    ->orWhere('shipping_phone', 'like', "%{$search}%")
                    ->orWhereHas('user', fn ($u) => $u->where('name', 'like', "%{$search}%")
                        ->orWhere('phone', 'like', "%{$search}%"));
            }))
            ->latest()
            ->paginate(20);

        return OrderResource::collection($orders);
    }

    public function show(Order $order): OrderResource
    {
        return new OrderResource($order->load([
            'user', 'items.product', 'items.variant', 'payment.attempts', 'delivery.deliveryBoy', 'warehouse', 'coupon',
        ]));
    }

    /**
     * "Revérifier le paiement": re-reads the payment's status from its
     * aggregator(s) and applies it (a confirmed payment confirms the order).
     * Never starts a new payment — unlike the shopper's own retry.
     */
    public function refreshPayment(Order $order): OrderResource
    {
        $payment = $order->payment;

        if (! $payment || ! $payment->isOnline()) {
            throw ValidationException::withMessages([
                'payment' => ['Cette commande ne fait pas l\'objet d\'un paiement en ligne.'],
            ]);
        }

        try {
            $this->gateways->refresh($payment);
        } catch (\Throwable $e) {
            Log::warning('admin_payment_refresh_failed', ['order_id' => $order->id, 'message' => $e->getMessage()]);

            throw ValidationException::withMessages([
                'payment' => ['Impossible de joindre l\'agrégateur pour le moment. Réessayez dans quelques instants.'],
            ]);
        }

        return $this->show($order->refresh());
    }

    public function updateStatus(UpdateOrderStatusRequest $request, Order $order): OrderResource
    {
        $status = $request->validated('status');
        $order->loadMissing('payment');

        if (in_array($status, self::FULFILMENT_STATUSES, true) && $order->awaitsOnlinePayment()) {
            throw ValidationException::withMessages([
                'status' => ["Le paiement en ligne de cette commande n'est pas confirmé (statut : {$order->payment->payment_status}). "
                    .'Elle ne peut pas être traitée tant que le paiement n\'est pas reçu : utilisez « Revérifier le paiement », '
                    .'ou proposez au client de repasser commande en espèces.'],
            ]);
        }

        // Cancelling an online order still waiting for its payment: asked to
        // its aggregator first — the shopper may have just paid, and the
        // order would be cancelled with their money in. Told, the admin can
        // still cancel (it is then listed for a refund, see PaymentIncident).
        if ($status === 'annulée' && $order->status !== 'annulée'
            && $order->payment?->isOnline() && $order->payment->payment_status === 'en_attente') {
            try {
                $this->gateways->refresh($order->payment);
            } catch (\Throwable $e) {
                Log::warning('admin_cancel_payment_recheck_failed', ['order_id' => $order->id, 'message' => $e->getMessage()]);
            }

            if ($order->payment->refresh()->payment_status === 'payé') {
                throw ValidationException::withMessages([
                    'status' => ['Le client vient de payer cette commande : son paiement est confirmé. Si vous l\'annulez quand même, '
                        .'il faudra le rembourser (l\'annulation sera listée dans les incidents de paiement). Renvoyez l\'annulation pour confirmer.'],
                ]);
            }
        }

        DB::transaction(function () use ($order, $status, $request) {
            $current = Order::query()->lockForUpdate()->findOrFail($order->id)->status;

            // Its stock and coupon were given back on cancellation and may be
            // gone since: bringing it back would sell stock that isn't there.
            if ($current === 'annulée' && $status !== 'annulée') {
                throw ValidationException::withMessages([
                    'status' => ['Une commande annulée ne peut pas être réactivée : son stock a été remis en vente. Créez une nouvelle commande.'],
                ]);
            }

            if ($status === 'annulée') {
                // Stock back, coupon released, unpaid payment failed — the
                // same as every other cancellation (OrderCancellation).
                $this->orderCancellation->cancel($order, $request->user()?->id, 'Commande annulée depuis l\'administration.', 'CANCELLED');

                return;
            }

            $order->update(['status' => $status]);
        });

        $order->refresh();

        $title = 'Commande '.$order->order_reference;
        $body = 'Le statut de votre commande est désormais : '.(self::STATUS_LABELS[$order->status] ?? $order->status).'.';

        // Was push-only before — the in-app inbox (UserNotification) never
        // recorded these, so a shopper who missed/dismissed the push had no
        // way to see it again later.
        $order->user->userNotifications()->create(['title' => $title, 'body' => $body, 'type' => 'order_status']);
        $this->pushNotifications->sendToUser(
            $order->user,
            $title,
            $body,
            ['order_id' => $order->id, 'status' => $order->status]
        );

        return new OrderResource($order->fresh(['user', 'items.product', 'payment', 'delivery', 'warehouse']));
    }
}
