<?php

namespace Tests\Feature;

use App\Models\CartItem;
use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentSetting;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CampayPaymentTest extends TestCase
{
    private const WEBHOOK_KEY = 'campay-webhook-test-key';

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.campay.sandbox' => true,
            'services.campay.username' => 'api-user',
            'services.campay.password' => 'api-pass',
            'services.campay.permanent_token' => null,
            'services.campay.webhook_key' => self::WEBHOOK_KEY,
            'app.frontend_url' => 'https://shop.test',
        ]);
    }

    private function activate(string $provider): void
    {
        PaymentSetting::current()->update(['active_provider' => $provider]);
    }

    private function fakeCampay(string $transactionStatus = 'SUCCESSFUL', ?array $collectResponse = null, int $collectStatus = 200): void
    {
        Http::fake([
            '*/api/token/' => Http::response(['token' => 'temp-token', 'expires_in' => 3600]),
            '*/api/collect/' => Http::response($collectResponse ?? [
                'reference' => 'campay-ref-1',
                'ussd_code' => '*126# for MTN or #150*50# for ORANGE',
                'operator' => 'MTN',
            ], $collectStatus),
            '*/api/get_payment_link/' => Http::response([
                'link' => 'https://demo.campay.net/pay/abc',
                'reference' => 'campay-link-ref',
            ]),
            '*/api/transaction/*' => Http::response(['reference' => 'campay-ref-1', 'status' => $transactionStatus]),
            '*/api/balance/' => Http::response(['total_balance' => 0]),
        ]);
    }

    private function prepareCart(User $user): Warehouse
    {
        $product = Product::factory()->create();
        $variant = ProductVariant::factory()->create(['product_id' => $product->id, 'base_price' => 5000]);
        $warehouse = Warehouse::factory()->create();

        Stock::factory()->create([
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'warehouse_id' => $warehouse->id,
            'quantity_available' => 10,
        ]);

        $cart = $user->carts()->create(['is_active' => true]);
        CartItem::create([
            'cart_id' => $cart->id,
            'product_id' => $product->id,
            'product_variant_id' => $variant->id,
            'quantity' => 1,
        ]);

        return $warehouse;
    }

    private function checkout(User $user, string $method = 'mobile_money', array $extra = [])
    {
        $warehouse = $this->prepareCart($user);

        return $this->actingAs($user, 'sanctum')->postJson('/api/v1/checkout', [
            'delivery_method' => 'retrait',
            'shipping_phone' => '670000020',
            'payment_method' => $method,
            'warehouse_id' => $warehouse->id,
        ] + $extra);
    }

    private function jwt(array $payload, string $key = self::WEBHOOK_KEY): string
    {
        $encode = fn (array $data) => rtrim(strtr(base64_encode(json_encode($data)), '+/', '-_'), '=');
        $head = $encode(['typ' => 'JWT', 'alg' => 'HS256']);
        $body = $encode($payload);
        $signature = rtrim(strtr(base64_encode(hash_hmac('sha256', "{$head}.{$body}", $key, true)), '+/', '-_'), '=');

        return "{$head}.{$body}.{$signature}";
    }

    public function test_mobile_money_checkout_sends_the_payment_prompt_straight_to_the_phone(): void
    {
        $this->activate('campay');
        $this->fakeCampay();
        $user = User::factory()->create();

        $response = $this->checkout($user);

        $response->assertCreated()
            ->assertJsonPath('data.payment.provider', 'campay')
            ->assertJsonPath('data.payment.flow', 'push')
            ->assertJsonPath('data.payment.checkout_url', null)
            ->assertJsonPath('data.payment.payment_phone', '237670000020')
            ->assertJsonPath('data.payment.ussd_code', '*126# for MTN or #150*50# for ORANGE');

        Http::assertSent(fn (HttpRequest $request) => str_ends_with($request->url(), '/api/collect/')
            && $request['from'] === '237670000020'
            && $request['amount'] === '5000'
            && $request['currency'] === 'XAF'
            && $request->hasHeader('Authorization', 'Token temp-token'));

        $payment = Payment::firstOrFail();
        $this->assertSame('campay-ref-1', $payment->transaction_reference);
        $this->assertSame('en_attente', $payment->payment_status);
        // Online order: the cart stays until the payment clears.
        $this->assertTrue($user->carts()->first()->is_active);
    }

    public function test_the_payment_can_be_sent_to_another_mobile_money_number(): void
    {
        $this->activate('campay');
        $this->fakeCampay();

        // A foreign number is refused — never guessed into a Cameroonian one.
        $this->checkout(User::factory()->create(), 'mobile_money', ['payment_phone' => '+33 6 12 34 56 78'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('payment_phone');

        $this->checkout(User::factory()->create(), 'mobile_money', ['payment_phone' => '+237699999999'])
            ->assertCreated()
            ->assertJsonPath('data.payment.payment_phone', '237699999999');

        Http::assertSent(fn (HttpRequest $request) => str_ends_with($request->url(), '/api/collect/')
            && $request['from'] === '237699999999');
    }

    public function test_card_checkout_goes_through_campays_payment_page_and_comes_back_to_the_site(): void
    {
        $this->activate('campay');
        $this->fakeCampay();

        $response = $this->checkout(User::factory()->create(), 'carte');

        $response->assertCreated()
            ->assertJsonPath('data.payment.flow', 'redirect')
            ->assertJsonPath('data.payment.checkout_url', 'https://demo.campay.net/pay/abc');

        $reference = $response->json('data.order_reference');
        Http::assertSent(fn (HttpRequest $request) => str_ends_with($request->url(), '/api/get_payment_link/')
            && $request['payment_options'] === 'CARD'
            && $request['redirect_url'] === "https://shop.test/fr/checkout/retour-paiement/{$reference}");
    }

    public function test_card_payment_is_refused_while_maviance_is_the_active_aggregator(): void
    {
        $this->activate('enkap');
        Http::fake();
        $user = User::factory()->create();

        $this->checkout($user, 'carte')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('payment_method');

        $this->assertSame(0, Order::count());
        $this->assertSame(10, Stock::firstOrFail()->quantity_available);
        Http::assertNothingSent();
    }

    public function test_a_rejected_number_still_creates_the_order_and_explains_why(): void
    {
        $this->activate('campay');
        $this->fakeCampay(collectResponse: ['message' => 'ER102 Unsupported Carrier phone number'], collectStatus: 400);

        $this->checkout(User::factory()->create())
            ->assertCreated()
            ->assertJsonPath('data.payment.transaction_reference', null)
            ->assertJsonPath('data.payment.initiation_error', 'Seuls les numéros MTN Mobile Money et Orange Money sont acceptés.');
    }

    public function test_a_successful_payment_confirms_the_order_and_empties_the_purchased_items(): void
    {
        $this->activate('campay');
        $this->fakeCampay('SUCCESSFUL');
        $user = User::factory()->create();
        $reference = $this->checkout($user)->json('data.order_reference');

        $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh")
            ->assertOk()
            ->assertJsonPath('data.payment.payment_status', 'payé')
            ->assertJsonPath('data.status', 'confirmée');

        $this->assertSame(0, $user->carts()->first()->items()->count());
    }

    public function test_polling_a_pending_payment_does_not_send_a_new_prompt(): void
    {
        $this->activate('campay');
        $this->fakeCampay('PENDING');
        $user = User::factory()->create();
        $reference = $this->checkout($user)->json('data.order_reference');

        $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh")
            ->assertOk()
            ->assertJsonPath('data.payment.payment_status', 'en_attente');

        $collects = collect(Http::recorded())->filter(fn ($pair) => str_ends_with($pair[0]->url(), '/api/collect/'));
        $this->assertCount(1, $collects);
    }

    public function test_a_retry_sends_a_new_prompt_possibly_to_another_number(): void
    {
        $this->activate('campay');
        $this->fakeCampay('FAILED');
        $user = User::factory()->create();
        $reference = $this->checkout($user)->json('data.order_reference');
        $firstExternalReference = Payment::firstOrFail()->merchant_reference;

        $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh", ['force' => true, 'payment_phone' => '699999999'])
            ->assertOk()
            ->assertJsonPath('data.payment.payment_phone', '237699999999');

        $payment = Payment::firstOrFail();
        $this->assertNotSame($firstExternalReference, $payment->merchant_reference);
        Http::assertSent(fn (HttpRequest $request) => str_ends_with($request->url(), '/api/collect/')
            && $request['from'] === '237699999999');
    }

    public function test_after_switching_aggregators_a_payment_in_progress_is_still_checked_with_its_own(): void
    {
        $this->activate('enkap');
        Http::fake([
            '*/token' => Http::response(['access_token' => 'enkap-token']),
            '*/api/order/status*' => Http::response(['status' => 'CONFIRMED']),
            '*/api/order' => Http::response(['orderTransactionId' => 'TXN-1', 'redirectUrl' => 'https://enkap.test/pay']),
        ]);
        $user = User::factory()->create();
        $reference = $this->checkout($user)->assertJsonPath('data.payment.provider', 'enkap')->json('data.order_reference');

        $this->activate('campay');

        $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh")
            ->assertOk()
            ->assertJsonPath('data.payment.payment_status', 'payé')
            ->assertJsonPath('data.payment.provider', 'enkap');

        Http::assertNotSent(fn (HttpRequest $request) => str_contains($request->url(), 'campay'));
    }

    public function test_after_switching_aggregators_a_retry_goes_through_the_new_one(): void
    {
        $this->activate('enkap');
        Http::fake([
            '*/token' => Http::response(['access_token' => 'enkap-token']),
            '*/api/order/status*' => Http::response(['status' => 'FAILED']),
            '*/api/order' => Http::response(['orderTransactionId' => 'TXN-1', 'redirectUrl' => 'https://enkap.test/pay']),
            '*/api/token/' => Http::response(['token' => 'temp-token', 'expires_in' => 3600]),
            '*/api/collect/' => Http::response(['reference' => 'campay-ref-9', 'ussd_code' => '*126#']),
        ]);
        $user = User::factory()->create();
        $reference = $this->checkout($user)->json('data.order_reference');
        // The Enkap attempt failed (Enkap itself says so — a retry first
        // re-checks it, since a still-payable one must never get a second).
        Payment::firstOrFail()->update(['payment_status' => 'échoué']);

        $this->activate('campay');

        $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh")
            ->assertOk()
            ->assertJsonPath('data.payment.provider', 'campay')
            ->assertJsonPath('data.payment.flow', 'push')
            ->assertJsonPath('data.payment.checkout_url', null)
            ->assertJsonPath('data.payment.transaction_reference', 'campay-ref-9');
    }

    public function test_a_signed_webhook_confirms_the_order_after_rechecking_with_campay(): void
    {
        $this->activate('campay');
        $this->fakeCampay('SUCCESSFUL');
        $reference = $this->checkout(User::factory()->create())->json('data.order_reference');

        $this->postJson('/api/v1/webhooks/campay', [
            'status' => 'SUCCESSFUL',
            'reference' => 'campay-ref-1',
            'endpoint' => 'collect',
            'signature' => $this->jwt(['iat' => time(), 'exp' => time() + 3600]),
        ])->assertNoContent();

        $this->assertSame('confirmée', Order::where('order_reference', $reference)->value('status'));
        Http::assertSent(fn (HttpRequest $request) => str_ends_with($request->url(), '/api/transaction/campay-ref-1/'));
    }

    public function test_the_webhook_also_accepts_get_callbacks(): void
    {
        $this->activate('campay');
        $this->fakeCampay('SUCCESSFUL');
        $this->checkout(User::factory()->create());

        $this->get('/api/v1/webhooks/campay?'.http_build_query([
            'status' => 'SUCCESSFUL',
            'reference' => 'campay-ref-1',
            'signature' => $this->jwt(['iat' => time()]),
        ]))->assertNoContent();

        $this->assertSame('payé', Payment::firstOrFail()->payment_status);
    }

    public function test_a_webhook_with_a_forged_or_missing_signature_is_rejected(): void
    {
        $this->activate('campay');
        $this->fakeCampay('SUCCESSFUL');
        $this->checkout(User::factory()->create());

        foreach ([$this->jwt(['iat' => time()], 'wrong-key'), 'not-a-jwt', '', $this->jwt(['exp' => time() - 3600])] as $signature) {
            $this->postJson('/api/v1/webhooks/campay', ['reference' => 'campay-ref-1', 'signature' => $signature])
                ->assertForbidden();
        }

        config(['services.campay.webhook_key' => null]);
        $this->postJson('/api/v1/webhooks/campay', ['reference' => 'campay-ref-1', 'signature' => $this->jwt(['iat' => time()])])
            ->assertForbidden();

        $this->assertSame('en_attente', Payment::firstOrFail()->payment_status);
    }

    public function test_a_webhook_for_an_unknown_transaction_is_a_no_op(): void
    {
        $this->postJson('/api/v1/webhooks/campay', ['reference' => 'nope', 'signature' => $this->jwt(['iat' => time()])])
            ->assertNotFound();
    }

    public function test_a_permanent_token_is_used_as_is(): void
    {
        config(['services.campay.permanent_token' => 'permanent-123']);
        $this->activate('campay');
        $this->fakeCampay();

        $this->checkout(User::factory()->create())->assertCreated();

        Http::assertSent(fn (HttpRequest $request) => str_ends_with($request->url(), '/api/collect/')
            && $request->hasHeader('Authorization', 'Token permanent-123'));
        Http::assertNotSent(fn (HttpRequest $request) => str_ends_with($request->url(), '/api/token/'));
    }

    public function test_the_checkout_knows_which_methods_are_available(): void
    {
        $this->getJson('/api/v1/payment-options')
            ->assertOk()
            ->assertJsonPath('data.online_methods', ['mobile_money'])
            ->assertJsonPath('data.mobile_money_flow', 'redirect');

        $this->activate('campay');

        $this->getJson('/api/v1/payment-options')
            ->assertJsonPath('data.online_methods', ['mobile_money', 'carte'])
            ->assertJsonPath('data.mobile_money_flow', 'push');
    }
}
