<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Tests\TestCase;

/** campay:check and campay:test-payment: what's run before going live. */
class CampayCommandsTest extends TestCase
{
    /** What Campay reports for the transaction, over what was asked for. */
    private array $transaction = [];

    private array $collected = [];

    protected function setUp(): void
    {
        parent::setUp();
        Sleep::fake();

        config([
            'services.campay.sandbox' => false,
            'services.campay.username' => 'api-user',
            'services.campay.password' => 'secret-password',
            'services.campay.permanent_token' => null,
            'services.campay.webhook_key' => 'secret-webhook-key',
        ]);
    }

    private function fakeCampay(int $tokenStatus = 200): void
    {
        Http::fake(function ($request) use ($tokenStatus) {
            $url = $request->url();

            return match (true) {
                str_ends_with($url, '/token/') => Http::response(['token' => 'secret-token', 'expires_in' => 3600], $tokenStatus),
                str_ends_with($url, '/balance/') => Http::response(['total_balance' => 1500, 'currency' => 'XAF']),
                str_ends_with($url, '/collect/') => (function () use ($request) {
                    $this->collected = $request->data();

                    return Http::response(['reference' => 'ref-1', 'ussd_code' => '*126#', 'operator' => 'mtn']);
                })(),
                str_contains($url, '/transaction/ref-1/') => Http::response($this->transaction + [
                    'reference' => 'ref-1',
                    'status' => 'SUCCESSFUL',
                    'amount' => $this->collected['amount'] ?? null,
                    'currency' => 'XAF',
                    'external_reference' => $this->collected['external_reference'] ?? null,
                ]),
                default => Http::response('', 404),
            };
        });
    }

    private function testPayment(string $phone = '670000000', int $amount = 100)
    {
        return $this->artisan('campay:test-payment', ['phone' => $phone, '--amount' => $amount])
            ->expectsConfirmation("PRODUCTION : débiter {$amount} FCFA RÉELS du +237670000000 ?", 'yes');
    }

    public function test_the_check_passes_without_starting_a_payment_or_printing_a_key(): void
    {
        $this->fakeCampay();

        $this->artisan('campay:check')
            ->expectsOutputToContain('PRODUCTION')
            ->expectsOutputToContain('Campay est prêt')
            ->doesntExpectOutputToContain('secret-')
            ->assertSuccessful();

        Http::assertNotSent(fn ($request) => str_contains($request->url(), '/collect/'));
    }

    public function test_the_check_fails_on_refused_keys(): void
    {
        $this->fakeCampay(tokenStatus: 400);

        $this->artisan('campay:check')->expectsOutputToContain('CAMPAY_SANDBOX=false')->assertFailed();
    }

    public function test_the_check_fails_on_a_missing_webhook_key(): void
    {
        config(['services.campay.webhook_key' => null]);
        $this->fakeCampay();

        $this->artisan('campay:check')->expectsOutputToContain('CAMPAY_WEBHOOK_KEY')->assertFailed();
    }

    public function test_the_check_spots_a_key_pasted_with_spaces(): void
    {
        config(['services.campay.username' => 'api-user ']);
        $this->fakeCampay();

        $this->artisan('campay:check')->expectsOutputToContain('espaces')->assertFailed();
    }

    public function test_the_webhook_check_is_accepted_by_the_real_webhook(): void
    {
        $answer = null;
        Http::fake(function ($request) use (&$answer) {
            if (str_contains($request->url(), '/webhooks/campay')) {
                $answer = $this->postJson('/api/v1/webhooks/campay', $request->data());

                return Http::response($answer->getContent(), $answer->status());
            }

            return Http::response(['token' => 't', 'total_balance' => 0]);
        });

        $this->artisan('campay:check', ['--webhook' => true, '--url' => 'https://api.shop.test/api/v1/webhooks/campay'])
            ->expectsOutputToContain('signature acceptée')
            ->assertSuccessful();

        $answer->assertNotFound();
    }

    public function test_the_webhook_check_tells_a_wrong_key_from_a_missing_route(): void
    {
        foreach ([[403, '', 'CAMPAY_WEBHOOK_KEY'], [404, '{"message":"Not found"}', 'pas déployée']] as [$status, $body, $expected]) {
            Http::swap(new \Illuminate\Http\Client\Factory);
            Http::fake([
                '*/webhooks/campay' => Http::response($body, $status),
                '*' => Http::response(['token' => 't', 'total_balance' => 0]),
            ]);

            $this->artisan('campay:check', ['--webhook' => true])->expectsOutputToContain($expected)->assertFailed();
        }
    }

    public function test_a_payment_is_never_started_without_a_yes(): void
    {
        $this->fakeCampay();

        $this->artisan('campay:test-payment', ['phone' => '670000000'])
            ->expectsConfirmation('PRODUCTION : débiter 100 FCFA RÉELS du +237670000000 ?', 'no')
            ->assertFailed();

        Http::assertNothingSent();
    }

    public function test_a_payment_is_never_started_unattended(): void
    {
        $this->fakeCampay();
        $this->withoutMockingConsoleOutput();

        $this->assertSame(1, $this->artisan('campay:test-payment', ['phone' => '670000000', '--no-interaction' => true]));

        Http::assertNothingSent();
    }

    public function test_a_bad_number_or_amount_is_refused_before_asking(): void
    {
        $this->fakeCampay();

        $this->artisan('campay:test-payment', ['phone' => '+33612345678'])->assertFailed();

        foreach (['501', '0', '-5', '10.5', 'abc'] as $amount) {
            $this->artisan('campay:test-payment', ['phone' => '670000000', '--amount' => $amount])->assertFailed();
        }

        Http::assertNothingSent();
    }

    public function test_a_validated_payment_passes(): void
    {
        $this->fakeCampay();

        $this->testPayment()->expectsOutputToContain('conforme')->assertSuccessful();

        $this->assertSame('100', $this->collected['amount']);
        $this->assertSame('237670000000', $this->collected['from']);
    }

    public function test_a_payment_the_site_would_not_accept_is_reported(): void
    {
        // e.g. fees added to what the shopper pays.
        $this->transaction = ['amount' => '102'];
        $this->fakeCampay();

        $this->testPayment()->expectsOutputToContain('attendu 100, reçu 102')->assertFailed();
    }

    public function test_a_refused_payment_and_one_left_pending_fail(): void
    {
        $this->fakeCampay();

        $this->transaction = ['status' => 'FAILED'];
        $this->testPayment()->expectsOutputToContain('refusé ou annulé')->assertFailed();

        $this->transaction = ['status' => 'PENDING'];
        $this->testPayment()->expectsOutputToContain('peut encore aboutir')->assertFailed();
    }
}
