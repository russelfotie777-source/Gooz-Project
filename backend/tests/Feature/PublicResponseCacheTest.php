<?php

namespace Tests\Feature;

use App\Jobs\RevalidateFrontendCache;
use App\Models\Announcement;
use App\Models\Product;
use App\Models\User;
use Illuminate\Support\Facades\Bus;
use Tests\TestCase;

// Public catalogue responses cached in Redis + the browser
// (CachePublicResponse), emptied by any admin change.
class PublicResponseCacheTest extends TestCase
{
    public function test_a_repeated_request_is_served_from_the_cache(): void
    {
        Product::factory()->withActiveVariant()->create();

        $first = $this->getJson('/api/v1/products')->assertOk();
        $second = $this->getJson('/api/v1/products')->assertOk();

        $this->assertSame('MISS', $first->headers->get('X-Cache'));
        $this->assertSame('HIT', $second->headers->get('X-Cache'));
        $this->assertSame($first->json(), $second->json());
    }

    public function test_the_browser_may_keep_it_privately_and_revalidate_with_an_etag(): void
    {
        $response = $this->getJson('/api/v1/categories')->assertOk();

        $cacheControl = (string) $response->headers->get('Cache-Control');
        $this->assertStringContainsString('private', $cacheControl);
        $this->assertStringContainsString('max-age=60', $cacheControl);
        $this->assertStringNotContainsString('public', $cacheControl);

        $etag = $response->headers->get('ETag');
        $this->assertNotEmpty($etag);

        $this->getJson('/api/v1/categories', ['If-None-Match' => $etag])->assertStatus(304);
    }

    public function test_query_parameter_order_does_not_matter(): void
    {
        $this->getJson('/api/v1/products?per_page=5&sort_by=name')->assertOk();

        $this->assertSame(
            'HIT',
            $this->getJson('/api/v1/products?sort_by=name&per_page=5')->headers->get('X-Cache')
        );
    }

    public function test_a_request_with_a_token_is_never_cached(): void
    {
        $response = $this->getJson('/api/v1/homepage-sections', ['Authorization' => 'Bearer whatever']);

        $this->assertNull($response->headers->get('X-Cache'));
    }

    public function test_an_admin_change_empties_the_cache(): void
    {
        $announcement = Announcement::factory()->create();
        $this->getJson('/api/v1/announcements')->assertOk();

        $this->actingAs(User::factory()->create(['role' => 'admin']), 'sanctum')
            ->deleteJson("/api/v1/admin/announcements/{$announcement->id}")
            ->assertSuccessful();

        $response = $this->getJson('/api/v1/announcements')->assertOk();
        $this->assertSame('MISS', $response->headers->get('X-Cache'));
        $this->assertNotContains($announcement->id, collect($response->json('data'))->pluck('id'));
    }

    public function test_a_storefront_revalidation_empties_it_too(): void
    {
        Bus::fake([RevalidateFrontendCache::class]);
        $this->getJson('/api/v1/products')->assertOk();

        RevalidateFrontendCache::dispatch(['products']);

        $this->assertSame('MISS', $this->getJson('/api/v1/products')->headers->get('X-Cache'));
    }

    public function test_a_shopper_write_does_not_empty_it(): void
    {
        $product = Product::factory()->withActiveVariant()->create();
        $this->getJson('/api/v1/products')->assertOk();

        $this->postJson("/api/v1/products/{$product->id}/view", ['session_token' => 'abc'])->assertNoContent();

        $this->assertSame('HIT', $this->getJson('/api/v1/products')->headers->get('X-Cache'));
    }

    public function test_errors_are_not_cached(): void
    {
        $this->getJson('/api/v1/products/999999')->assertNotFound();

        $this->assertNull($this->getJson('/api/v1/products/999999')->assertNotFound()->headers->get('X-Cache'));
    }
}
