<?php

namespace Tests\Feature;

use App\Models\CartItem;
use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentIncident;
use App\Models\PaymentSetting;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\PushNotificationService;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Tests\TestCase;

/**
 * What happens when a payment doesn't go the happy way: a shopper who
 * changes their mind after the payment page, an aggregator that times out
 * or never calls back, an order nobody pays, money that needs a refund.
 */
class PaymentRecoveryTest extends TestCase
{
    private const WEBHOOK_KEY = 'campay-webhook-test-key';

    /** Campay status of each transaction, by reference. */
    private array $campayStatuses = [];

    /** "ok" | "unopened_link" (404, Campay's "no result") | "down" (503) */
    private string $campayLookup = 'ok';

    /** "ok" | "timeout_once" | "reference_already_used" */
    private string $enkapOrderMode = 'ok';

    /** @var list<string> every merchantReference sent to Enkap */
    private array $enkapReferences = [];

    private int $collects = 0;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.campay.sandbox' => true,
            'services.campay.username' => 'api-user',
            'services.campay.password' => 'api-pass',
            'services.campay.permanent_token' => null,
            'services.campay.webhook_key' => self::WEBHOOK_KEY,
            'services.enkap.merchant_username' => 'merchant',
            'services.payments.retry_lock_minutes' => 5,
            'services.payments.unpaid_order_ttl_minutes' => 45,
            'services.payments.failed_order_ttl_minutes' => 20,
            'services.payments.expiry_reminder_minutes' => 10,
            'services.payments.reconcile_window_hours' => 48,
            'app.frontend_url' => 'https://shop.test',
        ]);

        Http::fake(function (HttpRequest $request) {
            $url = $request->url();

            if (str_ends_with($url, '/api/token/')) {
                return Http::response(['token' => 'campay-token', 'expires_in' => 3600]);
            }
            if (str_ends_with($url, '/api/collect/')) {
                $reference = 'campay-ref-'.(++$this->collects);
                $this->campayStatuses[$reference] = 'PENDING';

                return Http::response(['reference' => $reference, 'ussd_code' => '*126#', 'operator' => 'MTN']);
            }
            if (str_ends_with($url, '/api/get_payment_link/')) {
                return Http::response(['link' => 'https://demo.campay.net/pay/abc', 'reference' => 'campay-link-ref']);
            }
            if (preg_match('#/api/transaction/([^/]+)/$#', $url, $match)) {
                return match ($this->campayLookup) {
                    'unopened_link' => Http::response(['message' => 'No result'], 404),
                    'down' => Http::response('Service Unavailable', 503),
                    default => Http::response(['reference' => $match[1], 'status' => $this->campayStatuses[$match[1]] ?? 'PENDING']),
                };
            }
            if (str_ends_with($url, '/token')) {
                return Http::response(['access_token' => 'enkap-token']);
            }
            if (str_contains($url, '/api/order/status')) {
                return Http::response(['status' => 'CREATED']);
            }
            if (str_ends_with($url, '/api/order')) {
                $reference = $request->data()['merchantReference'];
                $this->enkapReferences[] = $reference;

                if ($this->enkapOrderMode === 'timeout_once' && count($this->enkapReferences) === 1) {
                    // Enkap stores the order, but the answer never reaches us…
                    return Http::failedConnection('cURL error 28: Operation timed out');
                }
                // A retry reference ends with "-R" + 4 characters; the order's
                // own reference (ORD-ymd-XXXXXX) can contain "-R" too.
                if (in_array($this->enkapOrderMode, ['timeout_once', 'reference_already_used'], true)
                    && ! preg_match('/-R[A-Z0-9]{4}$/', $reference)) {
                    // …so it refuses that reference from then on.
                    return Http::response(['code' => 'OBJECT_ALREADY_EXISTS'], 409);
                }

                return Http::response(['orderTransactionId' => 'TXN-'.count($this->enkapReferences), 'redirectUrl' => 'https://enkap.test/pay']);
            }

            return Http::response([], 404);
        });
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    private function activate(string $provider): void
    {
        PaymentSetting::current()->update(['active_provider' => $provider]);
    }

    /** @return array{0: Warehouse, 1: Stock} */
    private function prepareCart(User $user): array
    {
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
        CartItem::create(['cart_id' => $cart->id, 'product_id' => $product->id, 'product_variant_id' => $variant->id, 'quantity' => 1]);

        return [$warehouse, $stock];
    }

    private function addToCart(User $user, Warehouse $warehouse, int $price, int $quantity): Stock
    {
        $product = Product::factory()->create();
        $variant = ProductVariant::factory()->create(['product_id' => $product->id, 'base_price' => $price]);
        $stock = Stock::factory()->create([
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'warehouse_id' => $warehouse->id,
            'quantity_available' => 10,
            'quantity_reserved' => 0,
        ]);

        CartItem::create([
            'cart_id' => $user->carts()->where('is_active', true)->sole()->id,
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'quantity' => $quantity,
        ]);

        return $stock;
    }

    private function checkout(User $user, Warehouse $warehouse, array $extra = [])
    {
        return $this->actingAs($user, 'sanctum')->postJson('/api/v1/checkout', array_merge([
            'delivery_method' => 'retrait',
            'shipping_phone' => '670000020',
            'payment_method' => 'mobile_money',
            'warehouse_id' => $warehouse->id,
        ], $extra));
    }

    private function retry(User $user, string $reference)
    {
        return $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh", ['force' => true]);
    }

    private function campayWebhook(string $reference)
    {
        $encode = fn (array $data) => rtrim(strtr(base64_encode(json_encode($data)), '+/', '-_'), '=');
        $head = $encode(['typ' => 'JWT', 'alg' => 'HS256']);
        $body = $encode(['iat' => time(), 'exp' => time() + 3600]);
        $signature = rtrim(strtr(base64_encode(hash_hmac('sha256', "{$head}.{$body}", self::WEBHOOK_KEY, true)), '+/', '-_'), '=');

        return $this->postJson('/api/v1/webhooks/campay', [
            'status' => 'SUCCESSFUL',
            'reference' => $reference,
            'endpoint' => 'collect',
            'signature' => "{$head}.{$body}.{$signature}",
        ]);
    }

    // ── 1. A changed checkout is a new order, not the old one handed back ──

    public function test_an_identical_resubmission_still_hands_back_the_same_order(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        // Stored as 237699999999 once sent to Campay: still the same number.
        $first = $this->checkout($user, $warehouse, ['payment_phone' => '699999999'])->assertCreated()->json('data.order_reference');
        $second = $this->checkout($user, $warehouse, ['payment_phone' => '699999999'])->assertSuccessful()->json('data.order_reference');

        $this->assertSame($first, $second);
        $this->assertSame(1, Order::count());
        $this->assertSame(1, $this->collects, 'no second prompt');
    }

    public function test_resubmitting_after_changing_the_cart_replaces_the_order(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse, $firstStock] = $this->prepareCart($user);
        $old = $this->checkout($user, $warehouse)->json('data.order_reference');

        $secondStock = $this->addToCart($user, $warehouse, 20000, 3);
        // The first prompt can still be validated: the shopper chooses first
        // (see PaymentSafeguardsTest), then confirms abandoning it.
        $this->checkout($user, $warehouse)->assertStatus(409);
        $new = $this->checkout($user, $warehouse, ['replace_pending' => true])->assertCreated();

        $this->assertNotSame($old, $new->json('data.order_reference'));
        $this->assertEquals(65000, $new->json('data.total_amount'), 'the added items are in the order');
        $this->assertSame('annulée', Order::where('order_reference', $old)->sole()->status);
        $this->assertSame(9, $firstStock->fresh()->quantity_available, 'given back by the old order, taken by the new one');
        $this->assertSame(7, $secondStock->fresh()->quantity_available);
    }

    public function test_switching_to_cash_after_the_payment_page_places_a_cash_order(): void
    {
        $this->activate('enkap');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);
        $old = $this->checkout($user, $warehouse)->json('data.order_reference');

        $cash = $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])->assertCreated();

        $this->assertSame('espèces', $cash->json('data.payment.payment_method'));
        $this->assertNull($cash->json('data.payment.checkout_url'), 'not sent back to the payment page');
        $this->assertSame('annulée', Order::where('order_reference', $old)->sole()->status);
        $this->assertSame(9, $stock->fresh()->quantity_available);
    }

    public function test_changing_the_mobile_money_number_on_resubmission_sends_a_new_prompt_there(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse, ['payment_phone' => '699999999']);

        $this->checkout($user, $warehouse, ['payment_phone' => '677777777'])->assertStatus(409);
        $new = $this->checkout($user, $warehouse, ['payment_phone' => '677777777', 'replace_pending' => true])->assertCreated();

        $this->assertSame('237677777777', $new->json('data.payment.payment_phone'));
        $this->assertSame(2, Order::count());
    }

    public function test_a_different_checkout_waits_while_the_previous_payment_is_being_started(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $lock = Cache::lock('payment-attempt:'.Payment::sole()->id, 60);
        $lock->get(); // a retry is talking to Campay right now

        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('payment');

        $lock->release();
        $this->assertSame('en_attente', Order::sole()->status);
    }

    // ── 2. A Campay payment link nobody opened no longer blocks the cart ───

    public function test_an_unopened_campay_card_link_no_longer_blocks_the_cart(): void
    {
        $this->activate('campay');
        $this->campayLookup = 'unopened_link';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $old = $this->checkout($user, $warehouse, ['payment_method' => 'carte'])->json('data.order_reference');

        $this->travel(10)->minutes();
        $this->checkout($user, $warehouse, ['payment_method' => 'mobile_money'])->assertCreated();

        $this->assertSame('annulée', Order::where('order_reference', $old)->sole()->status);
    }

    public function test_an_old_order_is_still_left_alone_while_campay_is_down(): void
    {
        $this->activate('campay');
        $this->campayLookup = 'down';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->travel(10)->minutes();
        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])->assertStatus(422);

        $this->assertSame('en_attente', Order::sole()->status);
    }

    // ── 3. An Enkap timeout never breaks the checkout nor the retries ──────

    public function test_an_enkap_timeout_at_checkout_keeps_the_order_and_the_retry_works(): void
    {
        $this->activate('enkap');
        $this->enkapOrderMode = 'timeout_once';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $order = $this->checkout($user, $warehouse)->assertCreated();
        $this->assertNull($order->json('data.payment.transaction_reference'));
        $this->assertNotNull($order->json('data.payment.initiation_error'));

        $reference = $order->json('data.order_reference');
        $this->retry($user, $reference)->assertOk()->assertJsonPath('data.payment.checkout_url', 'https://enkap.test/pay');

        $this->assertSame($reference, $this->enkapReferences[0]);
        $this->assertStringStartsWith($reference.'-R', $this->enkapReferences[1], 'a fresh reference, never the one Enkap may have stored');
        $this->assertCount(2, $this->enkapReferences);
    }

    public function test_enkap_refusing_an_already_used_reference_is_retried_with_a_fresh_one(): void
    {
        $this->activate('enkap');
        $this->enkapOrderMode = 'reference_already_used';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $order = $this->checkout($user, $warehouse)->assertCreated();

        $order->assertJsonPath('data.payment.checkout_url', 'https://enkap.test/pay');
        $this->assertCount(2, $this->enkapReferences);
        $this->assertStringStartsWith($order->json('data.order_reference').'-R', Payment::sole()->merchant_reference);
    }

    public function test_a_failing_push_notification_does_not_keep_the_payment_from_starting(): void
    {
        $this->activate('campay');
        $this->mock(PushNotificationService::class, function ($mock) {
            $mock->shouldReceive('sendToUser')->andThrow(new RuntimeException('Redis is down'));
        });
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $this->checkout($user, $warehouse)
            ->assertCreated()
            ->assertJsonPath('data.payment.transaction_reference', 'campay-ref-1');
    }

    // ── 4. A lost webhook is caught up by the reconciliation ───────────────

    public function test_reconciliation_confirms_a_payment_whose_webhook_was_lost(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL'; // no callback ever arrives

        $this->artisan('payments:reconcile')->assertSuccessful();

        $this->assertSame('payé', Payment::sole()->payment_status);
        $this->assertSame('confirmée', Order::sole()->status);
    }

    public function test_reconciliation_leaves_payments_older_than_its_window_alone(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';

        $this->travel(49)->hours();
        $this->artisan('payments:reconcile')->assertSuccessful();

        $this->assertSame('en_attente', Payment::sole()->payment_status);
    }

    public function test_the_scheduler_runs_the_reconciliation_and_the_expiry(): void
    {
        $this->artisan('schedule:list')
            ->expectsOutputToContain('payments:reconcile')
            ->expectsOutputToContain('orders:expire-unpaid')
            ->assertSuccessful();
    }

    public function test_campay_callbacks_have_their_own_rate_limit(): void
    {
        for ($i = 0; $i < 130; $i++) {
            $this->postJson('/api/v1/webhooks/campay', ['reference' => 'x', 'signature' => 'a.b.c'])->assertStatus(403);
        }

        // …and didn't use up the shoppers' bucket either.
        $this->getJson('/api/v1/payment-options')->assertOk();
    }

    // ── 5. An order nobody pays gives its stock back ───────────────────────

    public function test_an_unpaid_online_order_expires_and_gives_its_stock_back(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $this->assertSame(9, $stock->fresh()->quantity_available);

        $this->travel(46)->minutes(); // still pending at Campay: 45 min
        $this->artisan('orders:expire-unpaid')->assertSuccessful();

        $order = Order::sole();
        $this->assertSame('annulée', $order->status);
        $this->assertSame('échoué', $order->payment->payment_status);
        $this->assertSame('EXPIRED', $order->payment->provider_status);
        $this->assertSame(10, $stock->fresh()->quantity_available);
        $this->assertTrue($user->userNotifications()->where('title', 'like', '%annulée%')->exists(), 'the shopper is told');
        $this->assertSame(1, $user->carts()->where('is_active', true)->sole()->items()->count(), 'the items wait in the cart');
    }

    public function test_a_recent_order_does_not_expire(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->travel(30)->minutes();
        $this->artisan('orders:expire-unpaid')->assertSuccessful();

        $this->assertSame('en_attente', Order::sole()->status);
    }

    public function test_an_order_whose_payment_was_retried_recently_does_not_expire(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->checkout($user, $warehouse)->json('data.order_reference');

        $this->travel(2)->hours();
        $this->retry($user, $reference)->assertOk();
        $this->travel(10)->minutes();
        $this->artisan('orders:expire-unpaid')->assertSuccessful();

        $this->assertSame('en_attente', Order::sole()->status);
    }

    public function test_an_old_order_paid_after_all_is_confirmed_not_expired(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';

        $this->travel(2)->hours();
        $this->artisan('orders:expire-unpaid')->assertSuccessful();

        $this->assertSame('confirmée', Order::sole()->status);
        $this->assertSame(9, $stock->fresh()->quantity_available);
    }

    public function test_an_old_order_is_not_expired_while_its_aggregator_cannot_be_reached(): void
    {
        $this->activate('campay');
        $this->campayLookup = 'down';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->travel(2)->hours();
        $this->artisan('orders:expire-unpaid')->assertSuccessful();

        $this->assertSame('en_attente', Order::sole()->status);
    }

    public function test_the_expiry_can_be_turned_off(): void
    {
        config(['services.payments.unpaid_order_ttl_minutes' => 0, 'services.payments.failed_order_ttl_minutes' => 0]);
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->travel(30)->days();
        $this->artisan('orders:expire-unpaid')->assertSuccessful();

        $this->assertSame('en_attente', Order::sole()->status);
    }

    // ── 6. Money that needs a refund is listed in the admin ────────────────

    public function test_a_shopper_charged_twice_is_listed_for_a_refund(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->checkout($user, $warehouse)->json('data.order_reference');
        $this->travel(6)->minutes();
        $this->retry($user, $reference)->assertOk();

        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';
        $this->campayStatuses['campay-ref-2'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-2')->assertNoContent();

        $incident = PaymentIncident::sole();
        $this->assertSame(PaymentIncident::COLLECTED_MORE_THAN_ONCE, $incident->type);
        $this->assertCount(2, $incident->details['paid_attempts']);
        $this->assertNull($incident->resolved_at);
    }

    public function test_money_arriving_for_an_expired_order_is_listed_for_a_refund(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $this->travel(61)->minutes();
        $this->artisan('orders:expire-unpaid');

        // The shopper confirms the old prompt anyway; the callback is lost.
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';
        $this->artisan('payments:reconcile');

        $this->assertSame('annulée', Order::sole()->status);
        $this->assertSame('payé', Payment::sole()->payment_status);
        $this->assertSame(PaymentIncident::PAID_CANCELLED_ORDER, PaymentIncident::sole()->type);
    }

    public function test_cancelling_a_paid_order_from_the_admin_is_listed_for_a_refund(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $order = $this->checkout($user, $warehouse)->json('data');
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/v1/admin/orders/{$order['id']}/status", ['status' => 'annulée'])
            ->assertOk();

        $this->assertSame(PaymentIncident::CANCELLED_PAID_ORDER, PaymentIncident::sole()->type);
    }

    public function test_staff_can_list_and_mark_incidents_handled(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $order = $this->checkout($user, $warehouse)->json('data');
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-1');
        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin, 'sanctum')->patchJson("/api/v1/admin/orders/{$order['id']}/status", ['status' => 'annulée']);
        $incident = PaymentIncident::sole();

        $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/payment-incidents')
            ->assertOk()
            ->assertJsonPath('meta.open_count', 1)
            ->assertJsonPath('data.0.order.order_reference', $order['order_reference'])
            ->assertJsonPath('data.0.payment.provider', 'campay')
            ->assertJsonPath('data.0.type_label', PaymentIncident::LABELS[PaymentIncident::CANCELLED_PAID_ORDER]);

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/v1/admin/payment-incidents/{$incident->id}/resolve", ['resolution_note' => ''])
            ->assertJsonValidationErrors('resolution_note');

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/v1/admin/payment-incidents/{$incident->id}/resolve", ['resolution_note' => 'Remboursé via Campay, réf. R-42'])
            ->assertOk()
            ->assertJsonPath('data.resolved_by', $admin->name);

        $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/payment-incidents')->assertJsonPath('meta.open_count', 0)->assertJsonCount(0, 'data');
        $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/payment-incidents?status=resolved')->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/v1/admin/payment-incidents/{$incident->id}/resolve", ['resolution_note' => 'encore'])
            ->assertUnprocessable();
    }

    public function test_incidents_are_reserved_to_staff_who_manage_orders(): void
    {
        $this->getJson('/api/v1/admin/payment-incidents')->assertUnauthorized();

        $shopper = User::factory()->create();
        $this->actingAs($shopper, 'sanctum')->getJson('/api/v1/admin/payment-incidents')->assertForbidden();
    }
}
