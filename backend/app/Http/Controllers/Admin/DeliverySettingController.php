<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\DeliverySetting\UpdateDeliverySettingRequest;
use App\Http\Resources\DeliverySettingResource;
use App\Jobs\RevalidateFrontendCache;
use App\Models\DeliverySetting;

/**
 * Singleton resource: there is exactly one delivery pricing configuration,
 * consumed directly by DeliveryFeeCalculator. No index/store/destroy.
 */
class DeliverySettingController extends Controller
{
    public function show(): DeliverySettingResource
    {
        return new DeliverySettingResource(DeliverySetting::current());
    }

    public function update(UpdateDeliverySettingRequest $request): DeliverySettingResource
    {
        $setting = DeliverySetting::current();
        $setting->update($request->validated());

        // The storefront's product pages show the min/max fee in their
        // structured data (shippingDetails).
        RevalidateFrontendCache::dispatch(['delivery']);

        return new DeliverySettingResource($setting->fresh());
    }
}
