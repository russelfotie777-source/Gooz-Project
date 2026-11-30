<?php

namespace Tests\Feature;

use App\Jobs\RevalidateFrontendCache;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Regression for product cards showing no photo while the product page
 * did: a variant moved to another product left its images behind with the
 * old product_id (cards read product.images, the page reads
 * variant.images) — seen live on products 394/395/396.
 */
class ProductImageConsistencyTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    private function imageFor(ProductVariant $variant, bool $primary = false): ProductImage
    {
        return ProductImage::create([
            'product_id' => $variant->product_id,
            'product_variant_id' => $variant->id,
            'image_url' => 'https://example.test/'.uniqid().'.avif',
            'thumbnail_url' => 'https://example.test/'.uniqid().'-thumb.avif',
            'is_primary' => $primary,
        ]);
    }

    public function test_moving_a_variant_to_another_product_moves_its_images_too(): void
    {
        $from = Product::factory()->create();
        $to = Product::factory()->create();
        $variant = ProductVariant::factory()->for($from)->create();
        $image = $this->imageFor($variant, primary: true);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson("/api/v1/variants/{$variant->id}", ['product_id' => $to->id])
            ->assertOk();

        $this->assertSame($to->id, $image->fresh()->product_id);
        // Target had no primary image yet — this one may stay primary.
        $this->assertTrue($image->fresh()->is_primary);

        $card = collect($this->getJson('/api/v1/products')->assertOk()->json('data'))->firstWhere('id', $to->id);
        $this->assertSame([$image->id], collect($card['images'])->pluck('id')->all());
    }

    public function test_moved_images_do_not_steal_the_target_products_primary(): void
    {
        $from = Product::factory()->create();
        $to = Product::factory()->create();
        $existingPrimary = $this->imageFor(ProductVariant::factory()->for($to)->create(), primary: true);
        $variant = ProductVariant::factory()->for($from)->create();
        $moved = $this->imageFor($variant, primary: true);

        $variant->update(['product_id' => $to->id]);

        $this->assertFalse($moved->fresh()->is_primary);
        $this->assertTrue($existingPrimary->fresh()->is_primary);
    }

    public function test_moving_a_variant_refreshes_the_old_products_min_price(): void
    {
        $from = Product::factory()->create();
        $to = Product::factory()->create();
        $variant = ProductVariant::factory()->for($from)->create(['base_price' => 5000]);

        $this->assertEquals(5000, $from->fresh()->min_price);

        $variant->update(['product_id' => $to->id]);

        $this->assertNull($from->fresh()->min_price);
        $this->assertEquals(5000, $to->fresh()->min_price);
    }

    public function test_data_fix_migration_realigns_already_split_images(): void
    {
        $old = Product::factory()->create();
        $new = Product::factory()->create();
        $existingPrimary = $this->imageFor(ProductVariant::factory()->for($new)->create(), primary: true);
        $variant = ProductVariant::factory()->for($new)->create();
        // State left by the old bug: variant on $new, its images still on $old.
        $split = ProductImage::create([
            'product_id' => $old->id,
            'product_variant_id' => $variant->id,
            'image_url' => 'https://example.test/split.avif',
            'is_primary' => true,
        ]);
        $productLevel = ProductImage::create([
            'product_id' => $old->id,
            'image_url' => 'https://example.test/product-level.avif',
        ]);

        $migration = require database_path('migrations/2026_11_30_090000_realign_variant_images_with_their_product.php');
        $migration->up();

        $this->assertSame($new->id, $split->fresh()->product_id);
        $this->assertFalse($split->fresh()->is_primary);
        $this->assertTrue($existingPrimary->fresh()->is_primary);
        // Images not tied to a variant are left alone.
        $this->assertSame($old->id, $productLevel->fresh()->product_id);
    }

    public function test_image_upload_rejects_a_variant_of_another_product(): void
    {
        Storage::fake('public');
        $product = Product::factory()->create();
        $foreignVariant = ProductVariant::factory()->for(Product::factory())->create();

        $this->actingAs($this->admin(), 'sanctum')
            ->post("/api/v1/products/{$product->id}/images", [
                'image' => UploadedFile::fake()->image('photo.png', 600, 600),
                'product_variant_id' => $foreignVariant->id,
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('product_variant_id');
    }

    public function test_image_changes_revalidate_the_frontend_product_cache(): void
    {
        Storage::fake('public');
        Bus::fake([RevalidateFrontendCache::class]);
        $admin = $this->admin();
        $product = Product::factory()->create();
        $variant = ProductVariant::factory()->for($product)->create();

        $id = $this->actingAs($admin, 'sanctum')
            ->post("/api/v1/products/{$product->id}/images", [
                'image' => UploadedFile::fake()->image('photo.png', 600, 600),
                'product_variant_id' => $variant->id,
            ], ['Accept' => 'application/json'])
            ->assertSuccessful()
            ->json('data.id');

        $this->actingAs($admin, 'sanctum')->putJson("/api/v1/images/{$id}", ['alt_text' => 'Face avant'])->assertOk();
        $this->actingAs($admin, 'sanctum')->deleteJson("/api/v1/images/{$id}")->assertNoContent();

        Bus::assertDispatchedTimes(RevalidateFrontendCache::class, 3);
    }
}
