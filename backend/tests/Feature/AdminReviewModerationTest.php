<?php

namespace Tests\Feature;

use App\Jobs\RevalidateFrontendCache;
use App\Models\Product;
use App\Models\Review;
use App\Models\User;
use Illuminate\Support\Facades\Bus;
use Tests\TestCase;

/**
 * Admin "Avis clients" page: pending reviews with the product's name and the
 * guest's name, paginated; approving one publishes it on the product page.
 */
class AdminReviewModerationTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    private function review(Product $product, array $attributes = []): Review
    {
        return $product->reviews()->create(array_merge([
            'guest_name' => 'Visiteur',
            'rating' => 4,
            'comment' => 'Bon produit',
        ], $attributes));
    }

    public function test_the_list_shows_pending_reviews_with_product_and_guest_names(): void
    {
        $product = Product::factory()->create(['name' => 'Caméra Wi-Fi 4MP']);
        $customer = User::factory()->create(['name' => 'Jean Client']);
        $this->review($product, ['guest_name' => 'Marie (visiteuse)']);
        $this->review($product, ['user_id' => $customer->id, 'guest_name' => null]);
        $this->review($product, ['guest_name' => 'Déjà publié', 'is_approved' => true]);

        $response = $this->actingAs($this->admin(), 'sanctum')
            ->getJson('/api/v1/admin/reviews')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.total', 2)
            ->assertJsonPath('data.0.product.name', 'Caméra Wi-Fi 4MP')
            ->assertJsonPath('data.0.product.id', $product->id);

        $names = collect($response->json('data'))->map(fn ($r) => $r['user']['name'] ?? $r['guest_name'])->all();
        $this->assertEqualsCanonicalizing(['Marie (visiteuse)', 'Jean Client'], $names);
    }

    public function test_the_list_is_paginated_by_20(): void
    {
        $product = Product::factory()->create();
        foreach (range(1, 23) as $i) {
            $this->review($product, ['guest_name' => "Visiteur {$i}"]);
        }

        $admin = $this->admin();
        $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/reviews')
            ->assertJsonCount(20, 'data')
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonPath('meta.total', 23);
        $this->actingAs($admin, 'sanctum')->getJson('/api/v1/admin/reviews?page=2')
            ->assertJsonCount(3, 'data');
    }

    public function test_approving_publishes_the_review_and_refreshes_the_site_cache(): void
    {
        Bus::fake([RevalidateFrontendCache::class]);
        $product = Product::factory()->create();
        $review = $this->review($product);

        $this->getJson("/api/v1/products/{$product->id}/reviews")->assertJsonCount(0, 'data');

        $this->actingAs($this->admin(), 'sanctum')
            ->patchJson("/api/v1/admin/reviews/{$review->id}/approve")
            ->assertOk()
            ->assertJsonPath('data.is_approved', true);

        $this->getJson("/api/v1/products/{$product->id}/reviews")
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.guest_name', 'Visiteur');
        Bus::assertDispatched(RevalidateFrontendCache::class);
        $this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/reviews')->assertJsonCount(0, 'data');
    }

    public function test_deleting_a_pending_review_removes_it_without_touching_the_site_cache(): void
    {
        Bus::fake([RevalidateFrontendCache::class]);
        $review = $this->review(Product::factory()->create());

        $this->actingAs($this->admin(), 'sanctum')
            ->deleteJson("/api/v1/admin/reviews/{$review->id}")
            ->assertNoContent();

        $this->assertDatabaseCount('reviews', 0);
        Bus::assertNotDispatched(RevalidateFrontendCache::class);
    }

    public function test_the_public_product_reviews_do_not_carry_the_product(): void
    {
        $product = Product::factory()->create();
        $this->review($product, ['is_approved' => true]);

        $review = $this->getJson("/api/v1/products/{$product->id}/reviews")->json('data.0');
        $this->assertArrayNotHasKey('product', $review);
    }

    public function test_moderation_is_reserved_to_staff_allowed_to_moderate_reviews(): void
    {
        $review = $this->review(Product::factory()->create());
        $customer = User::factory()->create(['role' => 'customer']);

        $this->getJson('/api/v1/admin/reviews')->assertUnauthorized();
        $this->actingAs($customer, 'sanctum')->getJson('/api/v1/admin/reviews')->assertForbidden();
        $this->actingAs($customer, 'sanctum')
            ->patchJson("/api/v1/admin/reviews/{$review->id}/approve")
            ->assertForbidden();

        $this->assertFalse($review->fresh()->is_approved);
    }
}
