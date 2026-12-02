<?php

namespace Tests\Feature;

use App\Models\CartItem;
use App\Models\Coupon;
use App\Models\Delivery;
use App\Models\InventoryLedger;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\PushNotificationService;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

/**
 * Cancelling an order from the admin leaves the data consistent: stock
 * back (if it hadn't left the warehouse), coupon released, unpaid payment
 * failed — see OrderCancellation.
 */
class AdminOrderCancellationTest extends TestCase
{
    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::factory()->create(['role' => 'admin']);
        $this->mock(PushNotificationService::class, fn ($mock) => $mock->shouldReceive('sendToUser'));
    }

    /** A real cash order placed through the checkout (stock taken, ledger written). */
    private function placeOrder(?string $couponCode = null): array
    {
        $user = User::factory()->create();
        $product = Product::factory()->create();
        $variant = ProductVariant::factory()->create(['product_id' => $product->id, 'base_price' => 5000]);
        $warehouse = Warehouse::factory()->create();
        $stock = Stock::factory()->create([
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'warehouse_id' => $warehouse->id,
            'quantity_available' => 10,
            'quantity_reserved' => 0,
        ]);
        $cart = $user->carts()->create(['is_active' => true]);
        CartItem::create(['cart_id' => $cart->id, 'product_id' => $product->id, 'product_variant_id' => $variant->id, 'quantity' => 3]);

        $reference = $this->actingAs($user, 'sanctum')->postJson('/api/v1/checkout', array_filter([
            'delivery_method' => 'retrait',
            'shipping_phone' => '670000020',
            'payment_method' => 'espèces',
            'warehouse_id' => $warehouse->id,
            'coupon_code' => $couponCode,
        ]))->assertCreated()->json('data.order_reference');

        return [Order::where('order_reference', $reference)->sole(), $stock];
    }

    private function setStatus(Order $order, string $status)
    {
        return $this->actingAs($this->admin, 'sanctum')
            ->patchJson("/api/v1/admin/orders/{$order->id}/status", ['status' => $status]);
    }

    public function test_cancelling_gives_the_stock_back_with_a_ledger_entry(): void
    {
        [$order, $stock] = $this->placeOrder();
        $this->assertSame(7, $stock->fresh()->quantity_available);

        $this->setStatus($order, 'annulée')->assertOk()->assertJsonPath('data.status', 'annulée');

        $this->assertSame(10, $stock->fresh()->quantity_available);
        $entry = InventoryLedger::where('movement_type', 'order_cancelled')->sole();
        $this->assertSame(3, $entry->quantity_delta);
        $this->assertSame($order->id, $entry->reference_id);
        $this->assertSame($this->admin->id, $entry->actor_id);
    }

    public function test_cancelling_releases_the_coupon_and_fails_the_unpaid_payment(): void
    {
        $coupon = Coupon::factory()->create(['code' => 'PROMO10', 'type' => 'percentage', 'value' => 10, 'used_count' => 0, 'max_uses' => null, 'min_order_amount' => 0, 'is_active' => true, 'expires_at' => null]);
        [$order] = $this->placeOrder('PROMO10');
        $this->assertSame(1, $coupon->fresh()->used_count);

        $this->setStatus($order, 'annulée')->assertOk();

        $this->assertSame(0, $coupon->fresh()->used_count);
        $this->assertSame('échoué', $order->payment->fresh()->payment_status);
        $this->assertSame('CANCELLED', $order->payment->fresh()->provider_status);
    }

    public function test_cancelling_twice_gives_the_stock_back_only_once(): void
    {
        [$order, $stock] = $this->placeOrder();

        $this->setStatus($order, 'annulée')->assertOk();
        $this->setStatus($order, 'annulée')->assertOk();

        $this->assertSame(10, $stock->fresh()->quantity_available);
        $this->assertSame(1, InventoryLedger::where('movement_type', 'order_cancelled')->count());
    }

    public function test_an_order_already_shipped_is_cancelled_without_touching_the_stock(): void
    {
        [$order, $stock] = $this->placeOrder();
        $this->setStatus($order, 'expédiée')->assertOk();

        $this->setStatus($order, 'annulée')->assertOk();

        $this->assertSame(7, $stock->fresh()->quantity_available, 'the items left the warehouse');
        $this->assertSame(0, InventoryLedger::where('movement_type', 'order_cancelled')->count());
    }

    public function test_a_paid_order_keeps_its_payment_and_is_flagged_for_a_refund(): void
    {
        Log::spy();
        [$order] = $this->placeOrder();
        $order->payment->update(['payment_status' => 'payé']);

        $this->setStatus($order, 'annulée')->assertOk();

        $this->assertSame('payé', $order->payment->fresh()->payment_status);
        Log::shouldHaveReceived('warning')->withArgs(fn ($message) => $message === 'cancelled_order_was_paid_refund_needed')->once();
    }

    public function test_a_cancelled_order_cannot_be_brought_back(): void
    {
        [$order, $stock] = $this->placeOrder();
        $this->setStatus($order, 'annulée')->assertOk();

        $this->setStatus($order, 'confirmée')->assertStatus(422)->assertJsonValidationErrors('status');

        $this->assertSame('annulée', $order->fresh()->status);
        $this->assertSame(10, $stock->fresh()->quantity_available);
    }

    public function test_a_cancelled_order_cannot_be_marked_delivered_by_the_driver(): void
    {
        [$order] = $this->placeOrder();
        $driver = User::factory()->create(['role' => 'delivery']);
        $delivery = Delivery::create(['order_id' => $order->id, 'delivery_boy_id' => $driver->id, 'delivery_status' => 'en_transit']);
        $this->setStatus($order, 'annulée')->assertOk();

        $this->actingAs($driver, 'sanctum')
            ->patchJson("/api/v1/deliveries/{$delivery->id}/status", ['delivery_status' => 'livré'])
            ->assertStatus(422);

        $this->assertSame('annulée', $order->fresh()->status);
    }
}
