<?php

namespace Tests\Feature;

use App\Jobs\SendStaffPushJob;
use App\Models\AdminNotification;
use App\Models\CartItem;
use App\Models\DeviceToken;
use App\Models\Order;
use App\Models\PaymentIncident;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\RolePermission;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\FirebaseMessaging;
use App\Services\Payments\PaymentStatusApplier;
use App\Services\PushNotificationService;
use Illuminate\Support\Facades\Bus;
use Mockery;
use Tests\TestCase;

/**
 * Admin notification bell + desktop push (StaffAlerts): what triggers an
 * alert, who receives it, and the bell's own endpoints.
 */
class StaffAlertsTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    /** Cash checkout of $quantity units out of $stock available. */
    private function cashCheckout(User $customer, int $quantity = 1, int $stock = 20): Order
    {
        $product = Product::factory()->create(['name' => 'Caméra Wi-Fi']);
        $variant = ProductVariant::factory()->create(['product_id' => $product->id, 'base_price' => 15000, 'name' => null]);
        Stock::factory()->create([
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'warehouse_id' => Warehouse::factory(),
            'quantity_available' => $stock,
            'quantity_reserved' => 0,
        ]);
        $cart = $customer->carts()->create(['is_active' => true]);
        CartItem::create(['cart_id' => $cart->id, 'product_id' => $product->id, 'product_variant_id' => $variant->id, 'quantity' => $quantity]);

        $this->actingAs($customer, 'sanctum')->postJson('/api/v1/checkout', [
            'delivery_method' => 'retrait',
            'shipping_phone' => '670000010',
            'payment_method' => 'espèces',
            'warehouse_id' => Warehouse::factory()->create()->id,
        ])->assertCreated();

        return Order::latest('id')->firstOrFail();
    }

    public function test_a_cash_order_alerts_the_staff_who_manage_orders_only(): void
    {
        Bus::fake([SendStaffPushJob::class]);
        $admin = $this->admin();
        $allowed = User::factory()->create(['role' => 'gestionnaire']);
        RolePermission::firstOrCreate(['role' => 'gestionnaire', 'permission' => 'manage-orders']);
        RolePermission::where('role', 'comptable')->where('permission', 'manage-orders')->delete();
        $notAllowed = User::factory()->create(['role' => 'comptable']);
        $inactive = User::factory()->create(['role' => 'admin', 'is_active' => false]);
        $customer = User::factory()->create(['name' => 'Jean Client']);

        $order = $this->cashCheckout($customer, quantity: 2);

        $alert = AdminNotification::where('user_id', $admin->id)->firstOrFail();
        $this->assertSame('order', $alert->type);
        $this->assertSame('Nouvelle commande', $alert->title);
        $this->assertSame("{$order->order_reference} · 30 000 FCFA · paiement à la livraison · Jean Client", $alert->body);
        $this->assertSame("/dashboard/commandes/{$order->id}", $alert->link);

        $this->assertSame(1, AdminNotification::where('user_id', $allowed->id)->count());
        $this->assertSame(0, AdminNotification::whereIn('user_id', [$notAllowed->id, $inactive->id, $customer->id])->count());
        Bus::assertDispatched(SendStaffPushJob::class);
    }

    public function test_an_online_order_alerts_once_its_payment_is_confirmed_and_only_once(): void
    {
        $admin = $this->admin();
        $order = $this->cashCheckout(User::factory()->create());
        $order->payment->update(['payment_method' => 'mobile_money', 'payment_status' => 'en_attente']);
        AdminNotification::query()->delete();

        $applier = app(PaymentStatusApplier::class);
        $applier->apply($order->payment->fresh(), 'payé', 'SUCCESSFUL');
        $applier->apply($order->payment->fresh(), 'payé', 'SUCCESSFUL');

        $alerts = AdminNotification::where('user_id', $admin->id)->get();
        $this->assertCount(1, $alerts);
        $this->assertSame('Nouvelle commande payée', $alerts[0]->title);
        $this->assertStringContainsString('Mobile Money', $alerts[0]->body);
    }

    public function test_stock_going_low_alerts_once_not_on_every_later_order(): void
    {
        $admin = $this->admin();

        $this->cashCheckout(User::factory()->create(), quantity: 4, stock: 8);
        $low = AdminNotification::where('user_id', $admin->id)->where('type', 'low_stock')->get();
        $this->assertCount(1, $low);
        $this->assertSame('Stock bas', $low[0]->title);
        $this->assertSame('Caméra Wi-Fi : plus que 4 unité(s) disponible(s).', $low[0]->body);

        // Plenty left: no stock alert.
        $this->cashCheckout(User::factory()->create(), quantity: 1, stock: 50);
        $this->assertSame(1, AdminNotification::where('type', 'low_stock')->count());
    }

    public function test_selling_the_last_units_is_a_stock_out_alert_even_when_already_low(): void
    {
        $admin = $this->admin();
        // 3 left (already under the threshold of 5), all 3 sold.
        $this->cashCheckout(User::factory()->create(), quantity: 3, stock: 3);

        $this->assertSame('Rupture de stock', AdminNotification::where('user_id', $admin->id)->where('type', 'low_stock')->value('title'));
    }

    public function test_a_new_review_alerts_the_moderators(): void
    {
        $admin = $this->admin();
        $product = Product::factory()->create(['name' => 'Routeur 4G']);

        $this->postJson("/api/v1/products/{$product->id}/reviews", [
            'rating' => 4,
            'comment' => 'Bonne portée.',
            'guest_name' => 'Marie',
        ])->assertOk();

        $alert = AdminNotification::where('user_id', $admin->id)->firstOrFail();
        $this->assertSame('review', $alert->type);
        $this->assertSame('Nouvel avis à modérer', $alert->title);
        $this->assertSame('Marie · 4/5 sur Routeur 4G — « Bonne portée. »', $alert->body);
        $this->assertSame('/dashboard/avis', $alert->link);
    }

    public function test_a_customer_ticket_alerts_the_support_team(): void
    {
        $admin = $this->admin();
        $customer = User::factory()->create(['name' => 'Paul']);

        $this->actingAs($customer, 'sanctum')->postJson('/api/v1/tickets', [
            'subject' => 'Colis non reçu',
            'category' => 'commande',
            'priority' => 'moyenne',
            'message' => 'Bonjour, je n\'ai pas reçu ma commande.',
        ])->assertCreated();

        $alert = AdminNotification::where('user_id', $admin->id)->firstOrFail();
        $this->assertSame('Nouveau ticket client', $alert->title);
        $this->assertSame('Paul : Colis non reçu', $alert->body);
        $this->assertStringStartsWith('/dashboard/tickets/', $alert->link);
    }

    public function test_a_payment_incident_alerts_once_even_if_recorded_again(): void
    {
        $admin = $this->admin();
        $payment = $this->cashCheckout(User::factory()->create())->payment;
        AdminNotification::query()->delete();

        PaymentIncident::record($payment, PaymentIncident::CANCELLED_PAID_ORDER, ['order_reference' => 'ORD-TEST']);
        PaymentIncident::record($payment, PaymentIncident::CANCELLED_PAID_ORDER, ['order_reference' => 'ORD-TEST']);

        $alerts = AdminNotification::where('user_id', $admin->id)->get();
        $this->assertCount(1, $alerts);
        $this->assertSame('Incident de paiement à traiter', $alerts[0]->title);
        $this->assertStringStartsWith('ORD-TEST · ', $alerts[0]->body);
    }

    public function test_the_bell_lists_only_my_alerts_with_the_unread_count_and_marks_them_read(): void
    {
        $me = $this->admin();
        $other = $this->admin();
        $mine = collect(range(1, 3))->map(fn ($i) => AdminNotification::create(['user_id' => $me->id, 'type' => 'order', 'title' => "Commande {$i}"]));
        $theirs = AdminNotification::create(['user_id' => $other->id, 'type' => 'order', 'title' => 'Pas à moi']);

        $this->actingAs($me, 'sanctum')->getJson('/api/v1/admin/alerts')
            ->assertOk()
            ->assertJsonCount(3, 'data')
            ->assertJsonPath('data.0.title', 'Commande 3')
            ->assertJsonPath('unread_count', 3);

        // Only what came after the last one seen (the admin's polling).
        $this->actingAs($me, 'sanctum')->getJson('/api/v1/admin/alerts?after='.$mine[1]->id)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.title', 'Commande 3');

        $this->actingAs($me, 'sanctum')->postJson("/api/v1/admin/alerts/{$mine[0]->id}/read")->assertNoContent();
        $this->actingAs($me, 'sanctum')->getJson('/api/v1/admin/alerts')->assertJsonPath('unread_count', 2);

        // Someone else's alert can't be touched.
        $this->actingAs($me, 'sanctum')->postJson("/api/v1/admin/alerts/{$theirs->id}/read")->assertNotFound();

        $this->actingAs($me, 'sanctum')->postJson('/api/v1/admin/alerts/read-all')->assertNoContent();
        $this->actingAs($me, 'sanctum')->getJson('/api/v1/admin/alerts')->assertJsonPath('unread_count', 0);
        $this->assertNull($theirs->fresh()->read_at);
    }

    public function test_the_bell_is_for_staff_only(): void
    {
        $this->getJson('/api/v1/admin/alerts')->assertUnauthorized();
        $this->actingAs(User::factory()->create(['role' => 'customer']), 'sanctum')
            ->getJson('/api/v1/admin/alerts')
            ->assertForbidden();
        // A staff role with no permission at all still has its bell.
        $this->actingAs(User::factory()->create(['role' => 'stagiaire']), 'sanctum')
            ->getJson('/api/v1/admin/alerts')
            ->assertOk();
    }

    public function test_desktop_push_goes_to_admin_browsers_only_and_customer_pushes_to_shop_devices_only(): void
    {
        $admin = $this->admin();
        $this->actingAs($admin, 'sanctum')->postJson('/api/v1/admin/device-tokens', ['token' => 'admin-browser'])->assertCreated();
        DeviceToken::create(['user_id' => $admin->id, 'token' => 'shop-phone', 'platform' => 'android', 'app' => 'storefront']);
        $this->assertDatabaseHas('device_tokens', ['token' => 'admin-browser', 'app' => 'admin', 'platform' => 'web']);

        $messaging = Mockery::mock(FirebaseMessaging::class);
        $messaging->shouldReceive('send')->once()
            ->withArgs(fn ($token, $title, $body, $data, $display) => $token === 'admin-browser'
                && $title === 'Nouvel avis à modérer'
                && $data['link'] === '/dashboard/avis'
                && $display === false)
            ->andReturn(['success' => true, 'invalidToken' => false]);
        $messaging->shouldReceive('send')->once()
            ->withArgs(fn ($token) => $token === 'shop-phone')
            ->andReturn(['success' => true, 'invalidToken' => false]);
        $this->app->instance(FirebaseMessaging::class, $messaging);

        (new SendStaffPushJob([$admin->id], 'review', 'Nouvel avis à modérer', 'x', '/dashboard/avis'))->handle($messaging);
        app(PushNotificationService::class)->sendToUser($admin, 'Commande', 'Votre commande est prête');
    }

    public function test_a_stale_admin_browser_token_is_removed(): void
    {
        $admin = $this->admin();
        DeviceToken::create(['user_id' => $admin->id, 'token' => 'old-browser', 'platform' => 'web', 'app' => 'admin']);
        $messaging = Mockery::mock(FirebaseMessaging::class);
        $messaging->shouldReceive('send')->andReturn(['success' => false, 'invalidToken' => true]);

        (new SendStaffPushJob([$admin->id], 'order', 'Nouvelle commande', 'x', null))->handle($messaging);

        $this->assertDatabaseMissing('device_tokens', ['token' => 'old-browser']);
    }
}
