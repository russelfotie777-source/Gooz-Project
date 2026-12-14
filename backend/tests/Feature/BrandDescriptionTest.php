<?php

namespace Tests\Feature;

use App\Models\Brand;
use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Tests\TestCase;

/**
 * A brand's introduction text (brand page + meta description): description
 * (French) and description_en, set from the admin and served only by the
 * brand endpoints — not inside every product's embedded brand.
 */
class BrandDescriptionTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    public function test_admin_sets_both_introductions_and_the_public_listing_serves_them(): void
    {
        $brand = Brand::factory()->create();

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson("/api/v1/brands/{$brand->id}", [
                'description' => 'Routeurs et switches.',
                'description_en' => 'Routers and switches.',
            ])
            ->assertOk()
            ->assertJsonPath('data.description', 'Routeurs et switches.')
            ->assertJsonPath('data.description_en', 'Routers and switches.');

        $this->getJson('/api/v1/brands')
            ->assertOk()
            ->assertJsonPath('data.0.description', 'Routeurs et switches.')
            ->assertJsonPath('data.0.description_en', 'Routers and switches.');
    }

    public function test_an_empty_field_clears_the_text(): void
    {
        $brand = Brand::factory()->create(['description' => 'Texte FR', 'description_en' => 'EN text']);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson("/api/v1/brands/{$brand->id}", ['description' => ''])
            ->assertOk()
            ->assertJsonPath('data.description', null)
            ->assertJsonPath('data.description_en', 'EN text');
    }

    public function test_products_embed_their_brand_without_the_introduction(): void
    {
        Category::factory()->create();
        $brand = Brand::factory()->create(['description' => 'Long texte', 'description_en' => 'Long text']);
        $product = Product::factory()->withActiveVariant()->create(['brand_id' => $brand->id]);

        $embedded = $this->getJson("/api/v1/products/{$product->id}")->assertOk()->json('data.brand');

        $this->assertSame($brand->name, $embedded['name']);
        $this->assertArrayNotHasKey('description', $embedded);
        $this->assertArrayNotHasKey('description_en', $embedded);
    }
}
