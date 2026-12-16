<?php

namespace Tests\Feature;

use App\Models\NewsletterSubscriber;
use App\Models\User;
use Tests\TestCase;

/**
 * Storefront footer sign-up (POST /newsletter/subscribe) and the admin
 * "Newsletter" page that lists and exports the addresses.
 */
class NewsletterTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    public function test_subscribing_stores_the_address_in_lowercase(): void
    {
        $this->postJson('/api/v1/newsletter/subscribe', ['email' => '  Jean.Dupont@Example.com '])
            ->assertCreated();

        $this->assertDatabaseHas('newsletter_subscribers', [
            'email' => 'jean.dupont@example.com',
            'unsubscribed_at' => null,
        ]);
    }

    public function test_subscribing_twice_keeps_a_single_row_whatever_the_case(): void
    {
        $this->postJson('/api/v1/newsletter/subscribe', ['email' => 'jean@example.com'])->assertCreated();
        $this->postJson('/api/v1/newsletter/subscribe', ['email' => 'JEAN@example.com'])->assertCreated();

        $this->assertSame(1, NewsletterSubscriber::count());
    }

    public function test_subscribing_again_reactivates_an_unsubscribed_address(): void
    {
        NewsletterSubscriber::create(['email' => 'jean@example.com', 'unsubscribed_at' => now()->subDay()]);

        $this->postJson('/api/v1/newsletter/subscribe', ['email' => 'jean@example.com'])->assertCreated();

        $this->assertNull(NewsletterSubscriber::first()->unsubscribed_at);
    }

    public function test_an_invalid_or_missing_email_is_rejected(): void
    {
        $this->postJson('/api/v1/newsletter/subscribe', ['email' => 'pas-un-email'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('email');

        $this->postJson('/api/v1/newsletter/subscribe', [])
            ->assertStatus(422)
            ->assertJsonValidationErrors('email');

        $this->assertSame(0, NewsletterSubscriber::count());
    }

    public function test_the_admin_list_is_reserved_to_staff_allowed_to_manage_users(): void
    {
        $this->getJson('/api/v1/admin/newsletter-subscribers')->assertUnauthorized();

        $customer = User::factory()->create(['role' => 'customer']);
        $this->actingAs($customer, 'sanctum')
            ->getJson('/api/v1/admin/newsletter-subscribers')
            ->assertForbidden();
        $this->actingAs($customer, 'sanctum')
            ->get('/api/v1/admin/newsletter-subscribers/export')
            ->assertForbidden();
    }

    public function test_the_admin_list_filters_by_status_and_search_and_gives_the_counts(): void
    {
        NewsletterSubscriber::create(['email' => 'alice@example.com']);
        NewsletterSubscriber::create(['email' => 'bob@example.com']);
        NewsletterSubscriber::create(['email' => 'carole@example.com', 'unsubscribed_at' => now()]);

        $admin = $this->admin();

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/newsletter-subscribers')
            ->assertOk()
            ->assertJsonCount(3, 'data')
            ->assertJsonPath('counts.active', 2)
            ->assertJsonPath('counts.unsubscribed', 1)
            ->assertJsonPath('meta.total', 3);

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/newsletter-subscribers?status=unsubscribed')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.email', 'carole@example.com');

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/newsletter-subscribers?status=active&q=bob')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.email', 'bob@example.com');

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/newsletter-subscribers?status=nimporte')
            ->assertStatus(422);
    }

    public function test_the_export_is_a_csv_of_the_filtered_subscribers(): void
    {
        $this->travelTo(now()->setTimezone('UTC')->setDate(2026, 12, 16)->setTime(14, 37));
        NewsletterSubscriber::create(['email' => 'alice@example.com']);
        NewsletterSubscriber::create(['email' => '=1+1@example.com']);
        NewsletterSubscriber::create(['email' => 'carole@example.com', 'unsubscribed_at' => now()]);

        $response = $this->actingAs($this->admin(), 'sanctum')
            ->get('/api/v1/admin/newsletter-subscribers/export?status=active');

        $response->assertOk();
        $this->assertStringContainsString('text/csv', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('newsletter-abonnes-', $response->headers->get('Content-Disposition'));

        $lines = array_values(array_filter(explode("\n", $response->streamedContent())));
        $this->assertStringStartsWith("\xEF\xBB\xBF", $lines[0]);
        $this->assertStringContainsString("Email;Statut;", $lines[0]);
        $this->assertCount(3, $lines); // header + 2 active
        // Stored in UTC, written in Cameroon time (UTC+1).
        $this->assertStringStartsWith('alice@example.com;Actif;"2026-12-16 15:37";', $lines[1]);
        // Formula-looking address neutralized for Excel.
        $this->assertStringStartsWith("'=1+1@example.com;Actif;", $lines[2]);
        $this->assertStringNotContainsString('carole@example.com', $response->streamedContent());
    }

    public function test_an_admin_can_delete_a_subscriber(): void
    {
        $subscriber = NewsletterSubscriber::create(['email' => 'alice@example.com']);

        $this->actingAs($this->admin(), 'sanctum')
            ->deleteJson("/api/v1/admin/newsletter-subscribers/{$subscriber->id}")
            ->assertNoContent();

        $this->assertSame(0, NewsletterSubscriber::count());
    }
}
