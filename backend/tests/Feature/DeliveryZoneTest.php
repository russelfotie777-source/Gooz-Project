<?php

namespace Tests\Feature;

use App\Models\Cart;
use App\Models\CartItem;
use App\Models\City;
use App\Models\DeliverySetting;
use App\Models\Neighborhood;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use Tests\TestCase;

/**
 * GPS delivery zone: when their quartier isn't listed, a shopper can be
 * delivered at their own GPS position / map pin, but only within
 * max_delivery_km (DeliverySetting) of Douala (config delivery.gps_zone).
 * Listed quartiers, whatever their city (Yaoundé too), always are.
 */
class DeliveryZoneTest extends TestCase
{
    // Warehouse in Akwa (Douala); NEAR is in Douala, FAR is Yaoundé (~200 km).
    private const NEAR = ['latitude' => 4.06, 'longitude' => 9.72];

    private const FAR = ['latitude' => 3.87, 'longitude' => 11.52];

    protected function setUp(): void
    {
        parent::setUp();

        Warehouse::factory()->create(['latitude' => 4.05, 'longitude' => 9.70]);
    }

    private function limitTo(?float $km): void
    {
        DeliverySetting::current()->update(['max_delivery_km' => $km]);
    }

    private function userWithCart(): User
    {
        $user = User::factory()->create();
        $product = Product::factory()->create();
        $variant = ProductVariant::factory()->create(['product_id' => $product->id, 'base_price' => 5000]);

        Stock::factory()->create([
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'warehouse_id' => Warehouse::factory(),
            'quantity_available' => 10,
            'quantity_reserved' => 0,
        ]);

        /** @var Cart $cart */
        $cart = $user->carts()->create(['is_active' => true]);
        CartItem::create([
            'cart_id' => $cart->id,
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'quantity' => 1,
        ]);

        return $user;
    }

    public function test_quote_within_the_radius_returns_a_fee(): void
    {
        $this->limitTo(30);

        $this->actingAs($this->userWithCart(), 'sanctum')
            ->postJson('/api/v1/delivery/quote', self::NEAR)
            ->assertOk()
            ->assertJsonStructure(['delivery_fee', 'distance_km', 'warehouse' => ['id', 'name']]);
    }

    public function test_quote_beyond_the_radius_is_refused_as_out_of_zone(): void
    {
        $this->limitTo(30);

        $this->actingAs($this->userWithCart(), 'sanctum')
            ->postJson('/api/v1/delivery/quote', self::FAR)
            ->assertStatus(422)
            ->assertJsonPath('out_of_zone', true)
            ->assertJsonPath('max_delivery_km', 30);
    }

    public function test_without_a_radius_any_distance_is_still_priced(): void
    {
        $this->limitTo(null);

        $this->actingAs($this->userWithCart(), 'sanctum')
            ->postJson('/api/v1/delivery/quote', self::FAR)
            ->assertOk();
    }

    public function test_a_listed_quartier_outside_douala_is_still_priced(): void
    {
        $this->limitTo(30);
        $neighborhood = $this->listedYaoundeQuartier();

        $this->getJson('/api/v1/delivery/estimate?neighborhood_id='.$neighborhood->id)
            ->assertOk()
            ->assertJsonStructure(['delivery_fee']);

        // The same point sent as coordinates (as the checkout does) is
        // recognized as that listed quartier, not a free GPS position.
        $this->actingAs($this->userWithCart(), 'sanctum')
            ->postJson('/api/v1/delivery/quote', self::FAR)
            ->assertOk();
    }

    public function test_checkout_to_a_listed_quartier_outside_douala_succeeds(): void
    {
        $this->limitTo(30);
        $this->listedYaoundeQuartier();

        $this->actingAs($this->userWithCart(), 'sanctum')
            ->postJson('/api/v1/checkout', [
                'delivery_method' => 'livraison',
                'shipping_phone' => '670000021',
                'payment_method' => 'espèces',
                'shipping_address' => 'Bastos, Yaoundé',
                'shipping_latitude' => self::FAR['latitude'],
                'shipping_longitude' => self::FAR['longitude'],
            ])
            ->assertCreated();
    }

    public function test_the_douala_zone_is_set_to_20_km_by_default(): void
    {
        $this->assertSame(20.0, DeliverySetting::current()->max_delivery_km);
    }

    private function listedYaoundeQuartier(): Neighborhood
    {
        $city = City::create(['name' => 'Yaoundé']);

        return Neighborhood::create(['city_id' => $city->id, 'name' => 'Bastos', ...self::FAR]);
    }

    public function test_checkout_beyond_the_radius_is_refused_without_creating_an_order(): void
    {
        $this->limitTo(30);

        $this->actingAs($this->userWithCart(), 'sanctum')
            ->postJson('/api/v1/checkout', [
                'delivery_method' => 'livraison',
                'shipping_phone' => '670000020',
                'payment_method' => 'espèces',
                'shipping_address' => 'Repère : carrefour Bastos',
                'shipping_latitude' => self::FAR['latitude'],
                'shipping_longitude' => self::FAR['longitude'],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('shipping_latitude');

        $this->assertSame(0, Order::count());
    }

    public function test_admin_can_set_and_clear_the_radius(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $settings = [
            'base_fee' => 500, 'free_radius_km' => 2, 'price_per_km' => 150, 'free_item_count' => 3,
            'price_per_extra_item' => 100, 'min_fee' => 800, 'max_fee' => 5000,
        ];

        $this->actingAs($admin, 'sanctum')
            ->putJson('/api/v1/admin/delivery-settings', [...$settings, 'max_delivery_km' => 25])
            ->assertOk()
            ->assertJsonPath('data.max_delivery_km', 25);

        $this->actingAs($admin, 'sanctum')
            ->putJson('/api/v1/admin/delivery-settings', [...$settings, 'max_delivery_km' => null])
            ->assertOk()
            ->assertJsonPath('data.max_delivery_km', null);
    }
}
