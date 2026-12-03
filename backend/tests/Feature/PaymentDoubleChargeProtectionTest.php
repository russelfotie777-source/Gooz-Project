<?php

namespace Tests\Feature;

use App\Models\CartItem;
use App\Models\Coupon;
use App\Models\InventoryLedger;
use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentAttempt;
use App\Models\PaymentSetting;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

/**
 * A shopper must never pay twice for one order, money that arrives must
 * never be lost, and an abandoned order must never block the cart forever:
 * see PaymentGatewayManager::startAttempt()/refresh() and
 * CheckoutController's handling of earlier pending orders.
 */
class PaymentDoubleChargeProtectionTest extends TestCase
{
    private const WEBHOOK_KEY = 'campay-webhook-test-key';

    /** Campay status of each transaction, by reference — changed by the tests. */
    private array $campayStatuses = [];

    /** Enkap status returned by /api/order/status, or null for "unreachable". */
    private ?string $enkapStatus = 'CREATED';

    private int $collects = 0;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.campay.username' => 'api-user',
            'services.campay.password' => 'api-pass',
            'services.campay.permanent_token' => null,
            'services.campay.webhook_key' => self::WEBHOOK_KEY,
            'services.enkap.merchant_username' => 'merchant',
            'services.payments.retry_lock_minutes' => 5,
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
            if (preg_match('#/api/transaction/([^/]+)/$#', $url, $match)) {
                return Http::response(['reference' => $match[1], 'status' => $this->campayStatuses[$match[1]] ?? 'PENDING']);
            }
            if (str_ends_with($url, '/token')) {
                return Http::response(['access_token' => 'enkap-token']);
            }
            if (str_contains($url, '/api/order/status')) {
                return $this->enkapStatus === null
                    ? Http::response('Service Unavailable', 503)
                    : Http::response(['status' => $this->enkapStatus]);
            }
            if (str_ends_with($url, '/api/order')) {
                return Http::response(['orderTransactionId' => 'TXN-ENKAP-1', 'redirectUrl' => 'https://enkap.test/pay']);
            }

            return Http::response([], 404);
        });
    }

    private function activate(string $provider): void
    {
        PaymentSetting::current()->update(['active_provider' => $provider]);
    }

    /** @return array{0: Warehouse, 1: Stock} */
    private function prepareCart(User $user, int $quantity = 1): array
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
        CartItem::create([
            'cart_id' => $cart->id,
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'quantity' => $quantity,
        ]);

        return [$warehouse, $stock];
    }

    private function postCheckout(User $user, Warehouse $warehouse, array $extra = [])
    {
        return $this->actingAs($user, 'sanctum')->postJson('/api/v1/checkout', [
            'delivery_method' => 'retrait',
            'shipping_phone' => '670000020',
            'payment_method' => 'mobile_money',
            'warehouse_id' => $warehouse->id,
        ] + $extra);
    }

    private function retry(User $user, string $reference)
    {
        return $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh", ['force' => true]);
    }

    private function collectCount(): int
    {
        return collect(Http::recorded())->filter(fn ($pair) => str_ends_with($pair[0]->url(), '/api/collect/'))->count();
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

    // ── Retries ────────────────────────────────────────────────────────────

    public function test_every_transaction_started_is_recorded_as_an_attempt(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $this->postCheckout($user, $warehouse)->assertCreated();

        $attempt = PaymentAttempt::sole();
        $this->assertSame('campay', $attempt->provider);
        $this->assertSame('campay-ref-1', $attempt->transaction_reference);
        $this->assertSame('en_attente', $attempt->status);
    }

    public function test_a_retry_is_refused_while_the_previous_prompt_can_still_be_confirmed(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->postCheckout($user, $warehouse)->json('data.order_reference');

        $this->retry($user, $reference)
            ->assertStatus(422)
            ->assertJsonPath('errors.payment.0', fn (string $message) => str_contains($message, 'déjà active sur ce numéro'));

        $this->assertSame(1, $this->collectCount());
        $this->assertSame(1, PaymentAttempt::count());
    }

    public function test_an_expired_maviance_session_counts_as_a_failed_payment(): void
    {
        $this->activate('enkap');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $this->enkapStatus = 'EXPIRED';

        $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh")
            ->assertOk()
            ->assertJsonPath('data.payment.payment_status', 'échoué');

        $this->assertSame('échoué', PaymentAttempt::sole()->status);
    }

    public function test_a_retry_after_a_failed_prompt_sends_a_new_one(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $this->campayStatuses['campay-ref-1'] = 'FAILED';

        $this->retry($user, $reference)
            ->assertOk()
            ->assertJsonPath('data.payment.transaction_reference', 'campay-ref-2');

        $this->assertSame(['échoué', 'en_attente'], PaymentAttempt::orderBy('id')->pluck('status')->all());
    }

    public function test_a_retry_when_the_previous_prompt_was_actually_paid_starts_nothing(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';

        $this->retry($user, $reference)
            ->assertOk()
            ->assertJsonPath('data.payment.payment_status', 'payé')
            ->assertJsonPath('data.status', 'confirmée');

        $this->assertSame(1, $this->collectCount());
    }

    public function test_money_arriving_for_a_replaced_prompt_still_confirms_the_order(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->postCheckout($user, $warehouse)->json('data.order_reference');

        // The shopper never saw the first prompt; past the lock window a
        // retry is allowed and sends a second one…
        $this->travel(6)->minutes();
        $this->retry($user, $reference)->assertOk()->assertJsonPath('data.payment.transaction_reference', 'campay-ref-2');

        // …then confirms the FIRST one after all.
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $payment = Payment::sole();
        $this->assertSame('payé', $payment->payment_status);
        $this->assertSame('campay-ref-1', $payment->transaction_reference, 'the payment points at the transaction the money came from');
        $this->assertSame('confirmée', Order::sole()->status);
    }

    public function test_two_confirmed_prompts_are_flagged_for_a_refund_and_confirm_the_order_once(): void
    {
        Log::spy();
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $this->travel(6)->minutes();
        $this->retry($user, $reference)->assertOk();

        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';
        $this->campayStatuses['campay-ref-2'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-2')->assertNoContent();

        $this->assertSame('payé', Payment::sole()->payment_status);
        $this->assertSame('confirmée', Order::sole()->status);
        $this->assertSame(1, $user->userNotifications()->where('type', 'order_status')->count());
        Log::shouldHaveReceived('critical')->withArgs(fn ($message) => $message === 'payment_collected_more_than_once')->once();
    }

    public function test_a_retry_on_a_paid_order_starts_nothing(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $this->retry($user, $reference)->assertOk()->assertJsonPath('data.payment.payment_status', 'payé');

        $this->assertSame(1, $this->collectCount());
    }

    // ── Checkout with an earlier pending order on the same cart ────────────

    public function test_resubmitting_the_checkout_right_away_hands_back_the_same_order(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $first = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $second = $this->postCheckout($user, $warehouse)->json('data.order_reference');

        $this->assertSame($first, $second);
        $this->assertSame(1, Order::count());
        $this->assertSame(1, $this->collectCount());
    }

    public function test_an_abandoned_order_from_the_previous_aggregator_is_replaced_and_its_stock_given_back(): void
    {
        // The exact situation met while testing: an Enkap order from weeks
        // ago, never paid, on the cart still in use — and Campay active now.
        $this->activate('enkap');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user, quantity: 2);
        $coupon = Coupon::factory()->create(['code' => 'PROMO10', 'type' => 'percentage', 'value' => 10, 'used_count' => 0, 'max_uses' => null, 'min_order_amount' => 0, 'is_active' => true, 'expires_at' => null]);
        $old = $this->postCheckout($user, $warehouse, ['coupon_code' => 'PROMO10'])->assertCreated()->json('data.order_reference');
        $this->assertSame(8, $stock->fresh()->quantity_available);
        $this->assertSame(1, $coupon->fresh()->used_count);

        $this->travel(3)->weeks();
        $this->activate('campay');
        $this->enkapStatus = 'CREATED'; // Enkap confirms: never paid

        $response = $this->postCheckout($user, $warehouse)->assertCreated();

        $this->assertNotSame($old, $response->json('data.order_reference'));
        $response->assertJsonPath('data.payment.provider', 'campay');

        $oldOrder = Order::where('order_reference', $old)->sole();
        $this->assertSame('annulée', $oldOrder->status);
        $this->assertSame('échoué', $oldOrder->payment->payment_status);
        // Given back (10 → 8 → 10), then taken by the new order (→ 8).
        $this->assertSame(8, $stock->fresh()->quantity_available);
        $this->assertSame(0, $coupon->fresh()->used_count);
        $this->assertDatabaseHas('inventory_ledgers', [
            'movement_type' => 'order_cancelled',
            'reference_id' => $oldOrder->id,
            'quantity_delta' => 2,
        ]);
        $this->assertSame(2, InventoryLedger::where('movement_type', 'order')->count());
    }

    public function test_an_old_order_whose_payment_failed_is_replaced_not_left_holding_stock(): void
    {
        // Same as above, but Enkap reports the old transaction FAILED — the
        // re-check marks the payment "échoué" before the order is replaced.
        $this->activate('enkap');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);
        $old = $this->postCheckout($user, $warehouse)->json('data.order_reference');

        $this->travel(3)->weeks();
        $this->activate('campay');
        $this->enkapStatus = 'FAILED';

        $this->postCheckout($user, $warehouse)->assertCreated()->assertJsonPath('data.payment.provider', 'campay');

        $this->assertSame('annulée', Order::where('order_reference', $old)->sole()->status);
        $this->assertSame(9, $stock->fresh()->quantity_available, 'only the new order holds stock');
        $this->assertSame(1, Order::where('status', 'en_attente')->count());
    }

    public function test_a_recently_failed_order_of_the_same_cart_is_replaced_too(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);
        $old = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $this->campayStatuses['campay-ref-1'] = 'FAILED';
        $this->actingAs($user, 'sanctum')->postJson("/api/v1/orders/{$old}/payment/refresh")->assertOk();

        $new = $this->postCheckout($user, $warehouse)->assertCreated()->json('data.order_reference');

        $this->assertNotSame($old, $new);
        $this->assertSame('annulée', Order::where('order_reference', $old)->sole()->status);
        $this->assertSame(9, $stock->fresh()->quantity_available);
    }

    public function test_an_old_pending_order_that_was_actually_paid_is_confirmed_not_replaced(): void
    {
        $this->activate('enkap');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $old = $this->postCheckout($user, $warehouse)->json('data.order_reference');

        $this->travel(2)->hours();
        $this->activate('campay');
        $this->enkapStatus = 'CONFIRMED';

        // Paid after all: its items leave the cart, nothing left to order.
        $this->postCheckout($user, $warehouse)->assertStatus(422)->assertJsonValidationErrors('cart');

        $this->assertSame('confirmée', Order::where('order_reference', $old)->sole()->status);
        $this->assertSame(1, Order::count());
        $this->assertSame(0, $this->collectCount());
    }

    public function test_an_old_pending_order_whose_aggregator_cannot_be_reached_is_left_alone(): void
    {
        $this->activate('enkap');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);
        $old = $this->postCheckout($user, $warehouse)->json('data.order_reference');

        $this->travel(2)->hours();
        $this->activate('campay');
        $this->enkapStatus = null; // Enkap down: can't prove it was never paid

        $this->postCheckout($user, $warehouse)->assertStatus(422)->assertJsonValidationErrors('payment');

        $this->assertSame('en_attente', Order::where('order_reference', $old)->sole()->status);
        $this->assertSame(1, Order::count());
        $this->assertSame(9, $stock->fresh()->quantity_available);
    }

    public function test_an_old_order_retried_a_minute_ago_is_still_in_progress(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $old = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $this->campayStatuses['campay-ref-1'] = 'FAILED';

        $this->travel(2)->hours();
        $this->retry($user, $old)->assertOk(); // fresh prompt, campay-ref-2

        $this->assertSame($old, $this->postCheckout($user, $warehouse)->json('data.order_reference'));
        $this->assertSame(1, Order::count());
    }

    public function test_money_arriving_for_a_replaced_order_is_recorded_and_flagged(): void
    {
        Log::spy();
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $old = $this->postCheckout($user, $warehouse)->json('data.order_reference');

        $this->travel(2)->hours();
        $this->postCheckout($user, $warehouse)->assertCreated(); // replaces it (still PENDING at Campay)

        // The shopper then confirms the old prompt anyway.
        $this->campayStatuses['campay-ref-1'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $oldOrder = Order::where('order_reference', $old)->sole();
        $this->assertSame('annulée', $oldOrder->status, 'never silently reinstated');
        $this->assertSame('payé', $oldOrder->payment->payment_status, 'the money is recorded');
        Log::shouldHaveReceived('critical')->withArgs(fn ($message) => $message === 'payment_received_for_cancelled_order')->once();
    }

    public function test_a_late_pending_status_does_not_revive_a_replaced_order(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $old = $this->postCheckout($user, $warehouse)->json('data.order_reference');
        $this->travel(2)->hours();
        $this->postCheckout($user, $warehouse)->assertCreated();

        $this->actingAs($user, 'sanctum')->postJson("/api/v1/orders/{$old}/payment/refresh")->assertOk();
        $this->retry($user, $old)->assertStatus(422);

        $oldOrder = Order::where('order_reference', $old)->sole();
        $this->assertSame('annulée', $oldOrder->status);
        $this->assertSame('échoué', $oldOrder->payment->payment_status);
    }
}
