<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\PaymentIncident;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Admin "Incidents de paiement": money that needs a refund (collected
 * twice, received for a cancelled order, order cancelled after payment) —
 * recorded by the payment flow itself (see PaymentIncident), listed here
 * until someone marks it handled, with a note of what was done.
 */
class PaymentIncidentController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['nullable', 'in:open,resolved'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $resolved = ($validated['status'] ?? 'open') === 'resolved';

        $paginator = PaymentIncident::query()
            ->with(['order.user', 'payment', 'resolver'])
            ->when($resolved, fn ($q) => $q->whereNotNull('resolved_at')->latest('resolved_at'))
            ->when(! $resolved, fn ($q) => $q->whereNull('resolved_at')->latest())
            ->paginate($validated['per_page'] ?? 20);

        return response()->json([
            'data' => collect($paginator->items())->map(fn (PaymentIncident $incident) => $this->present($incident))->all(),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'open_count' => PaymentIncident::query()->open()->count(),
            ],
        ]);
    }

    public function resolve(Request $request, PaymentIncident $paymentIncident): JsonResponse
    {
        $validated = $request->validate([
            'resolution_note' => ['required', 'string', 'min:3', 'max:1000'],
        ]);

        if ($paymentIncident->resolved_at) {
            throw ValidationException::withMessages([
                'resolution_note' => ['Cet incident a déjà été traité.'],
            ]);
        }

        $paymentIncident->update([
            'resolved_at' => now(),
            'resolved_by' => $request->user()->id,
            'resolution_note' => $validated['resolution_note'],
        ]);

        return response()->json(['data' => $this->present($paymentIncident->fresh(['order.user', 'payment', 'resolver']))]);
    }

    /** @return array<string, mixed> */
    private function present(PaymentIncident $incident): array
    {
        return [
            'id' => $incident->id,
            'type' => $incident->type,
            'type_label' => PaymentIncident::LABELS[$incident->type] ?? $incident->type,
            'amount' => $incident->amount,
            'details' => $incident->details,
            'order' => $incident->order ? [
                'id' => $incident->order->id,
                'order_reference' => $incident->order->order_reference,
                'status' => $incident->order->status,
                'client_name' => $incident->order->user?->name,
                'client_phone' => $incident->order->user?->phone ?? $incident->order->shipping_phone,
            ] : null,
            'payment' => $incident->payment ? [
                'provider' => $incident->payment->provider,
                'payment_method' => $incident->payment->payment_method,
                'payment_status' => $incident->payment->payment_status,
                'payment_phone' => $incident->payment->payment_phone,
                'transaction_reference' => $incident->payment->transaction_reference,
            ] : null,
            'created_at' => $incident->created_at,
            'resolved_at' => $incident->resolved_at,
            'resolved_by' => $incident->resolver?->name,
            'resolution_note' => $incident->resolution_note,
        ];
    }
}
