<?php

namespace Tests\Feature;

use App\Models\PaymentSetting;
use App\Models\User;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PaymentSettingTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    private function configureCampay(): void
    {
        config([
            'services.campay.username' => 'api-user',
            'services.campay.password' => 'api-pass',
            'services.campay.permanent_token' => null,
            'services.campay.webhook_key' => 'campay-webhook-key',
        ]);
    }

    public function test_guests_and_staff_without_the_permission_cannot_see_the_settings(): void
    {
        $this->getJson('/api/v1/admin/payment-settings')->assertUnauthorized();

        $staff = User::factory()->create(['role' => 'staff']);
        $this->actingAs($staff, 'sanctum')->getJson('/api/v1/admin/payment-settings')->assertForbidden();
    }

    public function test_maviance_is_active_by_default_and_every_aggregator_is_listed(): void
    {
        config(['services.campay.username' => null, 'services.campay.password' => null, 'services.campay.permanent_token' => null]);

        $response = $this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/payment-settings');

        $response->assertOk()
            ->assertJsonPath('data.active_provider', 'enkap')
            ->assertJsonPath('data.providers.0.key', 'enkap')
            ->assertJsonPath('data.providers.0.methods', ['mobile_money'])
            ->assertJsonPath('data.providers.1.key', 'campay')
            ->assertJsonPath('data.providers.1.methods', ['mobile_money', 'carte'])
            ->assertJsonPath('data.providers.1.configured', false);
    }

    public function test_switching_to_an_aggregator_without_api_keys_is_refused(): void
    {
        config(['services.campay.username' => null, 'services.campay.password' => null, 'services.campay.permanent_token' => null]);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/payment-settings', ['active_provider' => 'campay'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('active_provider');

        $this->assertSame('enkap', PaymentSetting::activeProvider());
    }

    public function test_switching_to_an_aggregator_without_its_webhook_secret_is_refused(): void
    {
        $this->configureCampay();
        config(['services.campay.webhook_key' => null]);

        $this->actingAs($this->admin(), 'sanctum')
            ->getJson('/api/v1/admin/payment-settings')
            ->assertJsonPath('data.providers.1.configured', false)
            ->assertJsonPath('data.providers.1.api_ready', true)
            ->assertJsonPath('data.providers.1.missing', ['clé webhook (CAMPAY_WEBHOOK_KEY)']);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/payment-settings', ['active_provider' => 'campay'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('active_provider');

        $this->assertSame('enkap', PaymentSetting::activeProvider());
    }

    public function test_the_connection_can_be_tested_before_the_webhook_secret_is_set(): void
    {
        $this->configureCampay();
        config(['services.campay.webhook_key' => null]);
        Http::fake([
            '*/api/token/' => Http::response(['token' => 'temp-token', 'expires_in' => 3600]),
            '*/api/balance/' => Http::response(['total_balance' => 0]),
        ]);

        $this->actingAs($this->admin(), 'sanctum')
            ->postJson('/api/v1/admin/payment-settings/test', ['provider' => 'campay'])
            ->assertOk()
            ->assertJsonPath('ok', true);
    }

    public function test_an_admin_can_switch_aggregators_and_the_checkout_follows_immediately(): void
    {
        $this->configureCampay();
        // Warm the cache first: the switch must invalidate it.
        $this->getJson('/api/v1/payment-options')->assertJsonPath('data.mobile_money_flow', 'redirect');

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/payment-settings', ['active_provider' => 'campay'])
            ->assertOk()
            ->assertJsonPath('data.active_provider', 'campay');

        $this->getJson('/api/v1/payment-options')->assertJsonPath('data.mobile_money_flow', 'push');
    }

    public function test_an_unknown_aggregator_is_rejected(): void
    {
        $this->actingAs($this->admin(), 'sanctum')
            ->putJson('/api/v1/admin/payment-settings', ['active_provider' => 'paypal'])
            ->assertUnprocessable();
    }

    public function test_the_connection_test_reports_success(): void
    {
        $this->configureCampay();
        Http::fake([
            '*/api/token/' => Http::response(['token' => 'temp-token', 'expires_in' => 3600]),
            '*/api/balance/' => Http::response(['total_balance' => 0]),
        ]);

        $this->actingAs($this->admin(), 'sanctum')
            ->postJson('/api/v1/admin/payment-settings/test', ['provider' => 'campay'])
            ->assertOk()
            ->assertJsonPath('ok', true);
    }

    public function test_the_connection_test_reports_rejected_keys(): void
    {
        $this->configureCampay();
        Http::fake(['*/api/token/' => Http::response(['detail' => 'bad credentials'], 400)]);

        $this->actingAs($this->admin(), 'sanctum')
            ->postJson('/api/v1/admin/payment-settings/test', ['provider' => 'campay'])
            ->assertUnprocessable()
            ->assertJsonPath('ok', false);
    }
}
