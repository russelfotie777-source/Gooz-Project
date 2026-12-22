<?php

namespace Tests\Feature;

use App\Jobs\RevalidateFrontendCache;
use App\Models\DeliverySetting;
use App\Models\User;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * Lowest/highest delivery fee, public for the storefront's product
 * structured data (shippingDetails): it must follow the admin settings.
 */
class DeliveryFeeRangeTest extends TestCase
{
    public function test_fee_range_is_public_and_follows_the_settings(): void
    {
        DeliverySetting::current()->update(['min_fee' => 1000, 'max_fee' => 4500]);

        $this->getJson('/api/v1/delivery/fee-range')
            ->assertOk()
            ->assertExactJson(['data' => ['min_fee' => 1000, 'max_fee' => 4500]]);
    }

    public function test_saving_the_settings_refreshes_the_storefront(): void
    {
        Queue::fake();
        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($admin, 'sanctum')->putJson('/api/v1/admin/delivery-settings', [
            'base_fee' => 800,
            'free_radius_km' => 2,
            'price_per_km' => 150,
            'free_item_count' => 1,
            'price_per_extra_item' => 200,
            'min_fee' => 800,
            'max_fee' => 6000,
            'max_delivery_km' => null,
        ])->assertOk();

        Queue::assertPushed(RevalidateFrontendCache::class);
        $this->getJson('/api/v1/delivery/fee-range')->assertJsonPath('data.max_fee', 6000);
    }
}
