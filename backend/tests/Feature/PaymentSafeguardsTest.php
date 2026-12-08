<?php

namespace Tests\Feature;

use App\Models\CartItem;
use App\Models\Order;
use App\Models\Payment;
use App\Models\PaymentAttempt;
use App\Models\PaymentIncident;
use App\Models\PaymentSetting;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Campay\CampayGateway;
use App\Services\Payments\PaymentUserException;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * The shopper is never charged twice behind their back, never sees a
 * technical error, never sends a prompt to a stranger; staff never ship an
 * unpaid order; a payment whose start timed out is still matched; an
 * unpaid order is reminded, then expires.
 */
class PaymentSafeguardsTest extends TestCase
{
    private const WEBHOOK_KEY = 'campay-webhook-test-key';

    /** Campay transactions by reference: status and the external_reference they carry. */
    private array $campay = [];

    /** "ok" | "timeout" | "server_error" | "invalid_number" */
    private string $collectMode = 'ok';

    /** Campay's answer for a payment link: "unopened" (404) | "opened" (PENDING) */
    private string $linkMode = 'unopened';

    private string $enkapStatus = 'CREATED';

    private bool $enkapTokenRejected = false;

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
            'app.frontend_url' => 'https://shop.test',
        ]);

        Http::fake(function (HttpRequest $request) {
            $url = $request->url();

            if (str_ends_with($url, '/api/token/')) {
                return Http::response(['token' => 'campay-token', 'expires_in' => 3600]);
            }
            if (str_ends_with($url, '/api/collect/')) {
                return match ($this->collectMode) {
                    'timeout' => Http::failedConnection('cURL error 28: Operation timed out after 20001 milliseconds'),
                    'server_error' => Http::response('Bad Gateway', 502),
                    'invalid_number' => Http::response(['message' => 'ER101 Invalid phone number'], 400),
                    default => $this->collect($request->data()['external_reference']),
                };
            }
            if (str_ends_with($url, '/api/get_payment_link/')) {
                $this->campay['campay-link-ref'] = ['status' => 'PENDING', 'external_reference' => $request->data()['external_reference']];

                return Http::response(['link' => 'https://demo.campay.net/pay/abc', 'reference' => 'campay-link-ref']);
            }
            if (preg_match('#/api/transaction/([^/]+)/$#', $url, $match)) {
                if ($match[1] === 'campay-link-ref' && $this->linkMode === 'unopened') {
                    return Http::response(['message' => 'No result'], 404);
                }
                $transaction = $this->campay[$match[1]] ?? null;

                return $transaction === null
                    ? Http::response(['message' => 'No result'], 404)
                    : Http::response(['reference' => $match[1]] + $transaction);
            }
            if (str_ends_with($url, '/token')) {
                return $this->enkapTokenRejected
                    ? Http::response(['error' => 'invalid_client', 'error_description' => 'Client Authentication failed'], 401)
                    : Http::response(['access_token' => 'enkap-token']);
            }
            if (str_contains($url, '/api/order/status')) {
                return Http::response(['status' => $this->enkapStatus]);
            }
            if (str_ends_with($url, '/api/order')) {
                return Http::response(['orderTransactionId' => 'TXN-1', 'redirectUrl' => 'https://enkap.test/pay']);
            }

            return Http::response([], 404);
        });
    }

    private function collect(string $externalReference)
    {
        $reference = 'campay-ref-'.(++$this->collects);
        $this->campay[$reference] = ['status' => 'PENDING', 'external_reference' => $externalReference];

        return Http::response(['reference' => $reference, 'ussd_code' => '*126#', 'operator' => 'MTN']);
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

    private function signature(): string
    {
        $encode = fn (array $data) => rtrim(strtr(base64_encode(json_encode($data)), '+/', '-_'), '=');
        $head = $encode(['typ' => 'JWT', 'alg' => 'HS256']);
        $body = $encode(['iat' => time(), 'exp' => time() + 3600]);

        return "{$head}.{$body}.".rtrim(strtr(base64_encode(hash_hmac('sha256', "{$head}.{$body}", self::WEBHOOK_KEY, true)), '+/', '-_'), '=');
    }

    private function campayWebhook(string $reference, ?string $externalReference = null)
    {
        return $this->postJson('/api/v1/webhooks/campay', array_filter([
            'status' => 'SUCCESSFUL',
            'reference' => $reference,
            'external_reference' => $externalReference,
            'endpoint' => 'collect',
            'signature' => $this->signature(),
        ]));
    }

    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    // ── A payment request the shopper can still validate: they choose ─────

    public function test_a_new_checkout_while_a_prompt_is_on_the_phone_asks_the_shopper_first(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);
        $old = $this->checkout($user, $warehouse, ['payment_phone' => '699999999'])->json('data.order_reference');

        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])
            ->assertStatus(409)
            ->assertJsonPath('code', 'pending_payment_in_progress')
            ->assertJsonPath('pending_payment.order_reference', $old)
            ->assertJsonPath('pending_payment.amount', 5000)
            ->assertJsonPath('pending_payment.flow', 'push')
            ->assertJsonPath('pending_payment.payment_phone', '237699999999')
            ->assertJsonPath('pending_payment.retry_available_at', fn ($value) => is_string($value));

        $this->assertSame(1, Order::count(), 'nothing placed');
        $this->assertSame('en_attente', Order::sole()->status, 'nothing cancelled');
        $this->assertSame(9, $stock->fresh()->quantity_available);
    }

    public function test_once_the_shopper_abandons_the_prompt_the_new_checkout_replaces_the_order(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $old = $this->checkout($user, $warehouse)->json('data.order_reference');

        $this->checkout($user, $warehouse, ['payment_method' => 'espèces', 'replace_pending' => true])
            ->assertCreated()
            ->assertJsonPath('data.payment.payment_method', 'espèces');

        $this->assertSame('annulée', Order::where('order_reference', $old)->sole()->status);
    }

    public function test_an_unused_maviance_page_is_replaced_without_asking(): void
    {
        $this->activate('enkap');
        $this->enkapStatus = 'CREATED';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])->assertCreated();
    }

    public function test_a_maviance_payment_already_under_way_asks_the_shopper_first(): void
    {
        $this->activate('enkap');
        $this->enkapStatus = 'IN_PROGRESS';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])
            ->assertStatus(409)
            ->assertJsonPath('pending_payment.flow', 'redirect');
    }

    public function test_a_campay_card_link_is_only_a_conflict_once_opened(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse, ['payment_method' => 'carte']);

        $this->linkMode = 'opened';
        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])->assertStatus(409);

        $this->linkMode = 'unopened';
        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])->assertCreated();
    }

    public function test_an_old_prompt_is_replaced_without_asking(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->travel(6)->minutes();
        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])->assertCreated();
    }

    // ── Sending the prompt again (point 7) ─────────────────────────────────

    public function test_a_retry_to_the_same_number_says_when_it_becomes_possible(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $order = $this->checkout($user, $warehouse)->assertCreated();
        $order->assertJsonPath('data.payment.retry_available_at', fn ($value) => is_string($value));

        $this->travel(2)->minutes();
        $this->retry($user, $order->json('data.order_reference'))
            ->assertStatus(422)
            ->assertJsonPath('errors.payment.0', fn (string $message) => str_contains($message, 'dans 3 min'));

        $this->travel(4)->minutes();
        $this->retry($user, $order->json('data.order_reference'))
            ->assertOk()
            ->assertJsonPath('data.payment.transaction_reference', 'campay-ref-2');
    }

    public function test_a_prompt_to_another_number_is_sent_once_the_shopper_confirms(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->checkout($user, $warehouse, ['payment_phone' => '699999999'])->json('data.order_reference');

        // Probably a typo: but the first prompt can still be validated.
        $this->retry($user, $reference, ['payment_phone' => '677777777'])
            ->assertStatus(409)
            ->assertJsonPath('pending_payment.payment_phone', '237699999999');
        $this->assertSame(1, $this->collects);

        $this->retry($user, $reference, ['payment_phone' => '677777777', 'replace_pending' => true])
            ->assertOk()
            ->assertJsonPath('data.payment.payment_phone', '237677777777');

        $this->assertSame(2, $this->collects);
        $this->assertSame(2, PaymentAttempt::count(), 'the first prompt stays tracked');
    }

    // ── Only messages written for the shopper (point 8) ────────────────────

    public function test_an_enkap_outage_shows_a_plain_message_not_its_error(): void
    {
        $this->activate('enkap');
        $this->enkapTokenRejected = true;
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $order = $this->checkout($user, $warehouse)->assertCreated();
        $order->assertJsonPath('data.payment.initiation_error', PaymentUserException::GENERIC);

        $this->retry($user, $order->json('data.order_reference'))
            ->assertStatus(422)
            ->assertJsonPath('errors.payment.0', PaymentUserException::GENERIC);
    }

    public function test_a_campay_refusal_the_shopper_can_act_on_is_shown(): void
    {
        $this->activate('campay');
        $this->collectMode = 'invalid_number';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $this->checkout($user, $warehouse)
            ->assertCreated()
            ->assertJsonPath('data.payment.initiation_error', fn (string $message) => str_contains($message, 'Numéro de téléphone invalide'));
    }

    // ── Cameroonian mobile money numbers only (point 12) ───────────────────

    public function test_a_foreign_number_is_refused_never_turned_into_a_cameroonian_one(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);

        $this->checkout($user, $warehouse, ['payment_phone' => '+33612345678'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('payment_phone');

        // No number given and a foreign delivery number: refused as well,
        // before the order takes any stock.
        $this->checkout($user, $warehouse, ['shipping_phone' => '+33612345678'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('payment_phone');

        $this->assertSame(0, Order::count());
        $this->assertSame(10, $stock->fresh()->quantity_available);
        $this->assertSame(0, $this->collects);
    }

    public function test_the_payment_page_flow_does_not_need_a_mobile_money_number(): void
    {
        $this->activate('enkap');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $this->checkout($user, $warehouse, ['shipping_phone' => '+33612345678'])->assertCreated();
    }

    public function test_a_retry_to_an_invalid_number_is_refused(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->checkout($user, $warehouse)->json('data.order_reference');
        $this->travel(6)->minutes();

        $this->retry($user, $reference, ['payment_phone' => '12345678'])->assertJsonValidationErrors('payment_phone');
    }

    public function test_every_way_of_typing_a_cameroonian_number_is_understood(): void
    {
        foreach (['670000000', '6 70 00 00 00', '+237 670 00 00 00', '00237670000000', '237670000000'] as $typed) {
            $this->assertSame('237670000000', CampayGateway::internationalPhone($typed), $typed);
        }

        $this->expectException(PaymentUserException::class);
        CampayGateway::internationalPhone('+33612345678');
    }

    // ── Staff never fulfil an unpaid online order (point 9) ────────────────

    public function test_staff_cannot_fulfil_an_online_order_whose_payment_is_not_confirmed(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $order = $this->checkout($user, $warehouse)->json('data');
        $admin = $this->admin();

        foreach (['confirmée', 'en_préparation', 'expédiée', 'livrée'] as $status) {
            $this->actingAs($admin, 'sanctum')
                ->patchJson("/api/v1/admin/orders/{$order['id']}/status", ['status' => $status])
                ->assertJsonValidationErrors('status');
        }

        $rider = User::factory()->create(['role' => 'delivery']);
        $this->actingAs($admin, 'sanctum')
            ->postJson("/api/v1/admin/orders/{$order['id']}/delivery", ['delivery_boy_id' => $rider->id])
            ->assertJsonValidationErrors(['delivery_boy_id' => 'paiement en ligne']);

        $this->assertSame('en_attente', Order::find($order['id'])->status);
    }

    public function test_staff_fulfil_a_paid_online_order_and_a_cash_order(): void
    {
        $this->activate('campay');
        $admin = $this->admin();

        $shopper = User::factory()->create();
        [$warehouse] = $this->prepareCart($shopper);
        $online = $this->checkout($shopper, $warehouse)->json('data');
        $this->campay['campay-ref-1']['status'] = 'SUCCESSFUL';
        $this->campayWebhook('campay-ref-1')->assertNoContent();

        $cashShopper = User::factory()->create();
        [$cashWarehouse] = $this->prepareCart($cashShopper);
        $cash = $this->checkout($cashShopper, $cashWarehouse, ['payment_method' => 'espèces'])->json('data');

        $this->actingAs($admin, 'sanctum')->patchJson("/api/v1/admin/orders/{$online['id']}/status", ['status' => 'en_préparation'])->assertOk();
        $this->actingAs($admin, 'sanctum')->patchJson("/api/v1/admin/orders/{$cash['id']}/status", ['status' => 'confirmée'])->assertOk();
    }

    public function test_cancelling_an_order_the_shopper_just_paid_warns_staff_first(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $order = $this->checkout($user, $warehouse)->json('data');
        $this->campay['campay-ref-1']['status'] = 'SUCCESSFUL'; // paid, callback not in yet
        $admin = $this->admin();

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/v1/admin/orders/{$order['id']}/status", ['status' => 'annulée'])
            ->assertJsonValidationErrors('status');
        $this->assertSame('confirmée', Order::find($order['id'])->status, 'the payment was applied');

        // Told, staff can still cancel it: then listed for a refund.
        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/v1/admin/orders/{$order['id']}/status", ['status' => 'annulée'])
            ->assertOk();
        $this->assertSame(PaymentIncident::CANCELLED_PAID_ORDER, PaymentIncident::sole()->type);
    }

    public function test_staff_can_recheck_a_payment_without_starting_a_new_one(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $order = $this->checkout($user, $warehouse)->json('data');
        $this->campay['campay-ref-1']['status'] = 'SUCCESSFUL';

        $this->actingAs($this->admin(), 'sanctum')
            ->postJson("/api/v1/admin/orders/{$order['id']}/payment/refresh")
            ->assertOk()
            ->assertJsonPath('data.status', 'confirmée')
            ->assertJsonPath('data.payment.payment_status', 'payé')
            ->assertJsonPath('data.payment.attempts.0.transaction_reference', 'campay-ref-1');

        $this->assertSame(1, $this->collects);
        $this->actingAs($user, 'sanctum')->postJson("/api/v1/admin/orders/{$order['id']}/payment/refresh")->assertForbidden();
    }

    public function test_attempts_are_never_shown_to_the_shopper(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $this->checkout($user, $warehouse)->assertJsonMissingPath('data.payment.attempts');
    }

    // ── A start that timed out is still matched ────────────────────────────

    public function test_a_prompt_whose_start_timed_out_is_tracked_and_explained(): void
    {
        $this->activate('campay');
        $this->collectMode = 'timeout';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $order = $this->checkout($user, $warehouse, ['payment_phone' => '699999999'])->assertCreated();

        $order->assertJsonPath('data.payment.initiation_error', fn (string $message) => str_contains($message, 'pas pu confirmer'));
        $order->assertJsonPath('data.payment.payment_phone', '237699999999');
        $attempt = PaymentAttempt::sole();
        $this->assertSame('UNCONFIRMED', $attempt->provider_status);
        $this->assertNull($attempt->transaction_reference);
        $this->assertNotNull($attempt->merchant_reference);

        // The prompt may be on that phone: no second one right away.
        $this->collectMode = 'ok';
        $this->retry($user, $order->json('data.order_reference'))->assertStatus(422);
        $this->assertSame(0, $this->collects);
    }

    public function test_a_server_error_from_campay_counts_as_an_unknown_outcome_too(): void
    {
        $this->activate('campay');
        $this->collectMode = 'server_error';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);

        $this->checkout($user, $warehouse)->assertCreated();

        $this->assertSame('UNCONFIRMED', PaymentAttempt::sole()->provider_status);
    }

    public function test_the_callback_of_a_prompt_whose_start_timed_out_confirms_the_order(): void
    {
        $this->activate('campay');
        $this->collectMode = 'timeout';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $external = PaymentAttempt::sole()->merchant_reference;

        // Campay did create it, and the shopper validated it.
        $this->campay['campay-late-1'] = ['status' => 'SUCCESSFUL', 'external_reference' => $external];
        $this->campayWebhook('campay-late-1', $external)->assertNoContent();

        $this->assertSame('campay-late-1', PaymentAttempt::sole()->transaction_reference);
        $this->assertSame('payé', Payment::sole()->payment_status);
        $this->assertSame('confirmée', Order::sole()->status);
    }

    public function test_a_callback_claiming_someone_elses_reference_is_not_trusted(): void
    {
        $this->activate('campay');
        $this->collectMode = 'timeout';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $external = PaymentAttempt::sole()->merchant_reference;

        // A genuine, paid Campay transaction — but not this one.
        $this->campay['campay-other'] = ['status' => 'SUCCESSFUL', 'external_reference' => 'someone-else'];
        $this->campayWebhook('campay-other', $external)->assertNotFound();

        $this->assertNull(PaymentAttempt::sole()->transaction_reference);
        $this->assertSame('en_attente', Payment::sole()->payment_status);
    }

    public function test_an_unconfirmed_prompt_blocks_replacement_only_for_a_while(): void
    {
        $this->activate('campay');
        $this->collectMode = 'timeout';
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->travel(10)->minutes();
        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])->assertStatus(422); // can't be ruled out yet

        $this->travel(25)->minutes();
        $this->checkout($user, $warehouse, ['payment_method' => 'espèces'])->assertCreated();
    }

    // ── Reminded, then expired, depending on the payment's state ───────────

    public function test_a_failed_payment_expires_after_twenty_minutes(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse, $stock] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $this->campay['campay-ref-1']['status'] = 'FAILED';
        $this->artisan('payments:reconcile');

        $this->travel(15)->minutes();
        $this->artisan('orders:expire-unpaid');
        $this->assertSame('en_attente', Order::sole()->status);

        $this->travel(6)->minutes();
        $this->artisan('orders:expire-unpaid');
        $this->assertSame('annulée', Order::sole()->status);
        $this->assertSame(10, $stock->fresh()->quantity_available);
    }

    public function test_a_payment_still_pending_expires_after_forty_five_minutes(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->travel(40)->minutes();
        $this->artisan('orders:expire-unpaid');
        $this->assertSame('en_attente', Order::sole()->status);

        $this->travel(6)->minutes();
        $this->artisan('orders:expire-unpaid');
        $this->assertSame('annulée', Order::sole()->status);
    }

    public function test_the_shopper_is_reminded_once_before_the_order_expires(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $reminders = fn () => $user->userNotifications()->where('type', 'payment_reminder');

        $this->travel(30)->minutes();
        $this->artisan('orders:expire-unpaid');
        $this->assertSame(0, $reminders()->count(), 'too early');

        $this->travel(6)->minutes(); // 36 min: 9 left
        $this->artisan('orders:expire-unpaid');
        $this->assertSame(1, $reminders()->count());
        $this->assertStringContainsString('dans environ 9 min', $reminders()->sole()->body);
        $this->assertNotNull(Order::sole()->payment_reminder_sent_at);

        $this->travel(5)->minutes();
        $this->artisan('orders:expire-unpaid');
        $this->assertSame(1, $reminders()->count(), 'once');
        $this->assertSame('en_attente', Order::sole()->status);
    }

    public function test_a_shopper_who_has_paid_is_never_reminded(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);
        $this->campay['campay-ref-1']['status'] = 'SUCCESSFUL'; // callback lost

        $this->travel(36)->minutes();
        $this->artisan('orders:expire-unpaid');

        $this->assertSame(0, $user->userNotifications()->where('type', 'payment_reminder')->count());
        $this->assertSame('confirmée', Order::sole()->status);
    }

    public function test_a_retry_after_the_reminder_earns_a_new_deadline_and_reminder(): void
    {
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $reference = $this->checkout($user, $warehouse)->json('data.order_reference');
        $this->travel(36)->minutes();
        $this->artisan('orders:expire-unpaid');

        $this->travel(1)->minutes();
        $this->retry($user, $reference)->assertOk(); // restarts the clock
        $this->travel(36)->minutes();
        $this->artisan('orders:expire-unpaid');

        $this->assertSame(2, $user->userNotifications()->where('type', 'payment_reminder')->count());
        $this->assertSame('en_attente', Order::sole()->status);
    }

    public function test_the_reminder_can_be_turned_off(): void
    {
        config(['services.payments.expiry_reminder_minutes' => 0]);
        $this->activate('campay');
        $user = User::factory()->create();
        [$warehouse] = $this->prepareCart($user);
        $this->checkout($user, $warehouse);

        $this->travel(40)->minutes();
        $this->artisan('orders:expire-unpaid');

        $this->assertSame(0, $user->userNotifications()->where('type', 'payment_reminder')->count());
    }

    // ── Behind a proxy, each shopper keeps their own rate limit ────────────

    public function test_behind_a_trusted_proxy_shoppers_do_not_share_one_rate_limit(): void
    {
        config(['trustedproxy.proxies' => '*']);

        for ($i = 0; $i < 121; $i++) {
            $last = $this->withHeader('X-Forwarded-For', '41.202.1.1')->getJson('/api/v1/payment-options');
        }
        $last->assertStatus(429);

        $this->withHeader('X-Forwarded-For', '41.202.2.2')->getJson('/api/v1/payment-options')->assertOk();
    }
}
