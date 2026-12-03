<?php

namespace Tests\Feature;

use App\Models\CartItem;
use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentAttempt;
use App\Models\PaymentIncident;
use App\Models\PaymentProviderSwitch;
use App\Models\PaymentSetting;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Payments\PaymentGateway;
use App\Services\Payments\PaymentGatewayManager;
use App\Services\Payments\PaymentStatusApplier;
use App\Services\PushNotificationService;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Lot 3: statuses applied exactly once and never from a stale read, money
 * that isn't what the order is owed never confirms it, the shopper's
 * language, the admin's view of the aggregators, and the registry that
 * lets a new aggregator be added.
 */
class PaymentReliabilityTest extends TestCase
{
    private const WEBHOOK_KEY = 'campay-webhook-test-key';

    /** Campay transactions by reference. */
    private array $campay = [];

    /** @var list<array<string, mixed>> */
    private array $linkRequests = [];

    /** @var list<array<string, mixed>> */
    private array $enkapOrders = [];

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
            'services.enkap.consumer_key' => 'ck',
            'services.enkap.consumer_secret' => 'cs',
            'services.enkap.merchant_username' => 'merchant',
            'services.enkap.webhook_token' => 'enkap-secret',
            'services.payments.retry_lock_minutes' => 5,
            'app.frontend_url' => 'https://shop.test',
        ]);

        Http::fake(function (HttpRequest $request) {
            $url = $request->url();

            if (str_ends_with($url, '/api/token/')) {
                return Http::response(['token' => 'campay-token', 'expires_in' => 3600]);
            }
            if (str_ends_with($url, '/api/collect/')) {
                $reference = 'campay-ref-'.(++$this->collects);
                $this->campay[$reference] = [
                    'status' => 'PENDING',
                    'amount' => $request->data()['amount'],
                    'currency' => 'XAF',
                    'external_reference' => $request->data()['external_reference'],
                ];

                return Http::response(['reference' => $reference, 'ussd_code' => '*126#', 'operator' => 'MTN']);
            }
            if (str_ends_with($url, '/api/get_payment_link/')) {
                $this->linkRequests[] = $request->data();

                return Http::response(['link' => 'https://demo.campay.net/pay/abc', 'reference' => 'campay-link-ref']);
            }
            if (preg_match('#/api/transaction/([^/]+)/$#', $url, $match)) {
                return isset($this->campay[$match[1]])
                    ? Http::response(['reference' => $match[1]] + $this->campay[$match[1]])
                    : Http::response(['message' => 'No result'], 404);
            }
            if (str_ends_with($url, '/token')) {
                return Http::response(['access_token' => 'enkap-token']);
            }
            if (str_contains($url, '/api/order/status')) {
                return Http::response(['status' => 'CREATED']);
            }
            if (str_ends_with($url, '/api/order')) {
                $this->enkapOrders[] = $request->data();

                return Http::response(['orderTransactionId' => 'TXN-1', 'redirectUrl' => 'https://enkap.test/pay']);
            }

            return Http::response([], 404);
        });
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    private function activate(string $provider): void
    {
        PaymentSetting::current()->update(['active_provider' => $provider]);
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
            'quantity_reserved' => 0,
        ]);

        $cart = $user->carts()->create(['is_active' => true]);
        CartItem::create(['cart_id' => $cart->id, 'product_id' => $product->id, 'product_variant_id' => $variant->id, 'quantity' => 1]);

        return $warehouse;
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

    private function retry(User $user, string $reference, array $extra = [])
    {
        return $this->actingAs($user, 'sanctum')
            ->postJson("/api/v1/orders/{$reference}/payment/refresh", ['force' => true] + $extra);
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

    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    // ── 13. Applied once, never from a stale read ──────────────────────────

    public function test_a_failure_seen_at_once_by_the_webhook_and_the_polling_notifies_once(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $this->checkout($user, $this->prepareCart($user));
        $id = Payment::sole()->id;

        // Both loaded the payment before either applied anything.
        $byWebhook = Payment::find($id);
        $byPolling = Payment::find($id);
        $applier = app(PaymentStatusApplier::class);
        $applier->apply($byWebhook, 'échoué', 'FAILED');
        $applier->apply($byPolling, 'échoué', 'FAILED');

        $this->assertSame(1, $user->userNotifications()->where('type', 'payment_failed')->count());
    }

    // ── 14. A status read for a replaced transaction changes nothing ───────

    public function test_a_late_status_for_a_replaced_transaction_does_not_fail_the_new_one(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $reference = $this->checkout($user, $this->prepareCart($user))->json('data.order_reference');
        $this->travel(6)->minutes();
        $this->retry($user, $reference)->assertOk(); // now on campay-ref-2

        // The shopper's polling had read campay-ref-1 just before the retry.
        app(PaymentStatusApplier::class)->apply(Payment::sole(), 'échoué', 'FAILED', 'campay-ref-1');

        $this->assertSame('en_attente', Payment::sole()->payment_status);
        $this->assertSame(0, $user->userNotifications()->where('type', 'payment_failed')->count());
    }

    public function test_money_received_on_a_replaced_transaction_still_counts(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $reference = $this->checkout($user, $this->prepareCart($user))->json('data.order_reference');
        $this->travel(6)->minutes();
        $this->retry($user, $reference)->assertOk();

        $this->campay['campay-ref-1']['status'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $this->assertSame('payé', Payment::sole()->payment_status);
        $this->assertSame('campay-ref-1', Payment::sole()->transaction_reference);
        $this->assertSame('confirmée', Order::sole()->status);
    }

    // ── 15. Money that isn't what the order is owed ────────────────────────

    public function test_a_payment_of_the_wrong_amount_never_confirms_the_order(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $this->checkout($user, $this->prepareCart($user));

        $this->campay['campay-ref-1']['status'] = 'SUCCESSFUL';
        $this->campay['campay-ref-1']['amount'] = '100';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $this->assertSame('en_attente', Order::sole()->status);
        $this->assertNotSame('payé', Payment::sole()->payment_status);
        $this->assertSame('MISMATCH', PaymentAttempt::sole()->provider_status);
        $incident = PaymentIncident::sole();
        $this->assertSame(PaymentIncident::PAYMENT_MISMATCH, $incident->type);
        $this->assertSame('amount', $incident->details['reason']);
        $this->assertEquals(100, $incident->details['received']);
    }

    public function test_a_transaction_carrying_another_reference_never_confirms_the_order(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $this->checkout($user, $this->prepareCart($user));

        $this->campay['campay-ref-1']['status'] = 'SUCCESSFUL';
        $this->campay['campay-ref-1']['external_reference'] = 'someone-elses-order';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $this->assertSame('en_attente', Order::sole()->status);
        $this->assertSame('reference', PaymentIncident::sole()->details['reason']);
    }

    public function test_an_amount_the_sandbox_reports_as_zero_is_not_held_against_the_payment(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $this->checkout($user, $this->prepareCart($user));

        $this->campay['campay-ref-1']['status'] = 'SUCCESSFUL';
        $this->campay['campay-ref-1']['amount'] = '0.00';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $this->assertSame('confirmée', Order::sole()->status);
        $this->assertSame(0, PaymentIncident::count());
    }

    // ── 16. Not a failure while an earlier prompt can still go through ─────

    public function test_a_declined_prompt_to_another_number_is_not_a_failure_while_the_first_is_valid(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $reference = $this->checkout($user, $this->prepareCart($user), ['payment_phone' => '699999999'])->json('data.order_reference');
        $this->retry($user, $reference, ['payment_phone' => '677777777', 'replace_pending' => true])->assertOk();

        $this->campay['campay-ref-2']['status'] = 'FAILED'; // the new one is declined
        $this->actingAs($user, 'sanctum')->postJson("/api/v1/orders/{$reference}/payment/refresh")->assertOk();

        $this->assertSame('en_attente', Payment::sole()->payment_status, 'campay-ref-1 can still be validated');
        $this->assertSame(0, $user->userNotifications()->where('type', 'payment_failed')->count());

        // Once the first one can't be validated any more, it is a failure.
        $this->travel(6)->minutes();
        $this->campay['campay-ref-1']['status'] = 'FAILED';
        $this->actingAs($user, 'sanctum')->postJson("/api/v1/orders/{$reference}/payment/refresh")->assertOk();
        $this->assertSame('échoué', Payment::sole()->payment_status);
        $this->assertSame(1, $user->userNotifications()->where('type', 'payment_failed')->count());
    }

    // ── 17. "Commande reçue" only for an order that is final ───────────────

    public function test_order_received_is_only_sent_for_a_cash_order(): void
    {
        $titles = [];
        $this->mock(PushNotificationService::class, function ($mock) use (&$titles) {
            $mock->shouldReceive('sendToUser')->andReturnUsing(function ($user, string $title) use (&$titles) {
                $titles[] = $title;
            });
        });
        $this->activate('campay');

        $online = User::factory()->create();
        $this->checkout($online, $this->prepareCart($online))->assertCreated();
        $this->assertNotContains('Commande reçue', $titles, 'not before it is paid');

        $cash = User::factory()->create();
        $this->checkout($cash, $this->prepareCart($cash), ['payment_method' => 'espèces'])->assertCreated();
        $this->assertContains('Commande reçue', $titles);
    }

    // ── The shopper's language ─────────────────────────────────────────────

    public function test_the_card_payment_page_sends_the_shopper_back_in_their_language(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $warehouse = $this->prepareCart($user);

        $order = $this->checkout($user, $warehouse, ['payment_method' => 'carte', 'locale' => 'en'])->assertCreated();

        $this->assertSame(
            'https://shop.test/en/checkout/retour-paiement/'.$order->json('data.order_reference'),
            $this->linkRequests[0]['redirect_url']
        );
        $this->assertSame('en', Order::sole()->locale);
    }

    public function test_without_a_language_it_stays_french(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();

        $this->checkout($user, $this->prepareCart($user), ['payment_method' => 'carte'])->assertCreated();

        $this->assertStringContainsString('/fr/checkout/retour-paiement/', $this->linkRequests[0]['redirect_url']);
    }

    public function test_the_maviance_page_is_in_the_shoppers_language(): void
    {
        $this->activate('enkap');
        $user = User::factory()->create();

        $this->checkout($user, $this->prepareCart($user), ['locale' => 'en'])->assertCreated();

        $this->assertSame('en', $this->enkapOrders[0]['langKey']);
    }

    public function test_an_unknown_language_is_refused(): void
    {
        $user = User::factory()->create();

        $this->checkout($user, $this->prepareCart($user), ['payment_method' => 'espèces', 'locale' => 'de'])
            ->assertJsonValidationErrors('locale');
    }

    // ── The admin's view of the aggregators ────────────────────────────────

    public function test_switching_aggregators_is_kept_in_a_history_with_who_did_it(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin, 'sanctum')->putJson('/api/v1/admin/payment-settings', ['active_provider' => 'campay'])->assertOk();
        $this->actingAs($admin, 'sanctum')->putJson('/api/v1/admin/payment-settings', ['active_provider' => 'campay'])->assertOk(); // no change
        $response = $this->actingAs($admin, 'sanctum')->putJson('/api/v1/admin/payment-settings', ['active_provider' => 'enkap'])->assertOk();

        $this->assertSame(2, PaymentProviderSwitch::count());
        $response->assertJsonPath('data.updated_by', $admin->name)
            ->assertJsonPath('data.history.0.from_provider', 'campay')
            ->assertJsonPath('data.history.0.to_provider', 'enkap')
            ->assertJsonPath('data.history.0.by', $admin->name)
            ->assertJsonPath('data.history.1.to_provider', 'campay');
    }

    public function test_the_admin_sees_payments_in_flight_and_where_to_point_the_webhooks(): void
    {
        config(['services.enkap.notification_url' => 'https://api.shop.test/api/v1/webhooks/enkap?token=enkap-secret']);
        $this->activate('campay');
        $user = User::factory()->create();
        $this->checkout($user, $this->prepareCart($user));

        $response = $this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/payment-settings')->assertOk();

        $response->assertJsonPath('data.providers.1.key', 'campay')
            ->assertJsonPath('data.providers.1.pending_payments', 1)
            ->assertJsonPath('data.providers.0.pending_payments', 0)
            ->assertJsonPath('data.providers.1.webhook_url', url('/api/v1/webhooks/campay'))
            ->assertJsonPath('data.providers.0.webhook_url', 'https://api.shop.test/api/v1/webhooks/enkap');
        $this->assertStringNotContainsString('enkap-secret', $response->getContent(), 'the webhook secret is never shown');
    }

    public function test_the_payments_report_says_which_aggregator_took_each_payment(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        $this->checkout($user, $this->prepareCart($user));
        $cash = User::factory()->create();
        $this->checkout($cash, $this->prepareCart($cash), ['payment_method' => 'espèces']);
        $admin = $this->admin();

        $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/reports/payments?provider=campay')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.provider', 'campay')
            ->assertJsonPath('data.0.transaction_reference', 'campay-ref-1');

        $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/reports/payments')->assertJsonCount(2, 'data');
    }

    public function test_the_settings_row_exists_from_the_start(): void
    {
        $this->assertSame(1, PaymentSetting::count());
        $this->assertSame('enkap', PaymentSetting::activeProvider());
    }

    // ── A new aggregator is a class and a tag ──────────────────────────────

    public function test_a_newly_registered_aggregator_is_offered_in_the_admin(): void
    {
        $this->app->instance('test.gateway', new class implements PaymentGateway
        {
            public function key(): string
            {
                return 'notchpay';
            }

            public function label(): string
            {
                return 'Notch Pay';
            }

            public function supportedMethods(): array
            {
                return ['mobile_money'];
            }

            public function flow(string $paymentMethod): string
            {
                return 'redirect';
            }

            public function canStillBePaid(\App\Models\PaymentAttempt $attempt): bool
            {
                return true;
            }

            public function missingSettings(): array
            {
                return [];
            }

            public function hasApiCredentials(): bool
            {
                return true;
            }

            public function webhookUrl(): string
            {
                return 'https://shop.test/api/v1/webhooks/notchpay';
            }

            public function checkConnection(): void {}

            public function initiate(\App\Models\Order $order, Payment $payment): void {}

            public function fetchStatus(string $transactionReference): ?array
            {
                return null;
            }
        });
        $this->app->tag(['test.gateway'], 'payment.gateways');

        $this->assertSame(['enkap', 'campay', 'notchpay'], array_keys(app(PaymentGatewayManager::class)->all()));
        $this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/payment-settings')
            ->assertJsonPath('data.providers.2.label', 'Notch Pay');
    }
}
