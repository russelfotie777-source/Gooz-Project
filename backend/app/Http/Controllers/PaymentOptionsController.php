<?php

namespace App\Http\Controllers;

use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Http\JsonResponse;

class PaymentOptionsController extends Controller
{
    /**
     * What the checkout can offer right now, depending on the aggregator
     * active in the admin: which online methods (card only with Campay) and
     * how mobile money is completed ("redirect" to the aggregator's page, or
     * "push" — a prompt sent straight to the shopper's phone).
     *
     * Only fetched by the checkout page. No database query: the active
     * aggregator is cached (PaymentSetting::activeProvider()).
     */
    public function show(PaymentGatewayManager $gateways): JsonResponse
    {
        $gateway = $gateways->active();

        return response()->json(['data' => [
            'online_methods' => $gateway->supportedMethods(),
            'mobile_money_flow' => $gateway->key() === 'campay' ? 'push' : 'redirect',
        ]]);
    }
}
