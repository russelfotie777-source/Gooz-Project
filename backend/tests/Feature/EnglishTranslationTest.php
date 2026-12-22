<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Tests\TestCase;

/**
 * English versions of the product and category texts, shown on the /en
 * pages of the storefront (null = not translated yet).
 */
class EnglishTranslationTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    public function test_admin_can_set_the_english_product_texts(): void
    {
        $product = Product::factory()->withActiveVariant()->create(['name' => 'Routeur WiFi']);

        $this->actingAs($this->admin(), 'sanctum')->putJson("/api/v1/products/{$product->id}", [
            'name_en' => 'WiFi router',
            'description_en' => 'A fast dual-band router.',
            'meta_description_en' => 'Fast dual-band WiFi router, delivered in Douala.',
            'specifications_en' => [['label' => 'Weight', 'value' => '350 g']],
            'product_details_en' => 'Built for heavy indoor use.',
            'more_info_en' => '2-year warranty.',
        ])->assertOk();

        $this->getJson("/api/v1/products/{$product->id}")
            ->assertOk()
            ->assertJsonPath('data.name', 'Routeur WiFi')
            ->assertJsonPath('data.name_en', 'WiFi router')
            ->assertJsonPath('data.description_en', 'A fast dual-band router.')
            ->assertJsonPath('data.meta_description_en', 'Fast dual-band WiFi router, delivered in Douala.')
            ->assertJsonPath('data.specifications_en', [['label' => 'Weight', 'value' => '350 g']])
            ->assertJsonPath('data.product_details_en', 'Built for heavy indoor use.')
            ->assertJsonPath('data.more_info_en', '2-year warranty.');
    }

    public function test_an_untranslated_product_exposes_empty_english_texts(): void
    {
        $product = Product::factory()->withActiveVariant()->create();

        $response = $this->getJson("/api/v1/products/{$product->id}")->assertOk();

        $this->assertNull($response->json('data.name_en'));
        $this->assertNull($response->json('data.description_en'));
        $response->assertJsonPath('data.specifications_en', []);
    }

    public function test_english_meta_description_is_capped_like_the_french_one(): void
    {
        $product = Product::factory()->create();

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson("/api/v1/products/{$product->id}", ['meta_description_en' => str_repeat('a', 301)])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('meta_description_en');
    }

    public function test_search_also_matches_the_english_name(): void
    {
        $product = Product::factory()->withActiveVariant()->create([
            'name' => 'Multimètre numérique',
            'name_en' => 'Digital multimeter',
        ]);
        Product::factory()->withActiveVariant()->create(['name' => 'Câble réseau']);

        $ids = collect($this->getJson('/api/v1/products?q=multimeter')->assertOk()->json('data'))->pluck('id');

        $this->assertSame([$product->id], $ids->all());
    }

    public function test_admin_can_set_the_english_category_name(): void
    {
        $category = Category::factory()->create(['name' => 'Câblage']);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson("/api/v1/categories/{$category->id}", ['name_en' => 'Cabling'])
            ->assertOk();

        $this->getJson('/api/v1/categories')
            ->assertOk()
            ->assertJsonPath('data.0.name', 'Câblage')
            ->assertJsonPath('data.0.name_en', 'Cabling');
    }

    public function test_the_catalogue_translation_migration_only_fills_empty_fields(): void
    {
        $hub = Product::factory()->create(['slug' => 'hub-usb-c-type-c-11-en-1-macbook-high-quality-shp00019']);
        $router = Product::factory()->create([
            'slug' => 'routeur-wifi-tenda-ac6-double-bande-ac1200-mu-mimo',
            'name_en' => 'Name written by an admin',
        ]);
        $other = Product::factory()->create(['slug' => 'not-in-the-translation-file']);
        $category = Category::factory()->create(['slug' => 'cablage']);

        (require database_path('migrations/2026_12_22_100100_fill_english_translations.php'))->up();

        $hub->refresh();
        $this->assertSame('High-Quality 11-in-1 USB-C [Type-C] Hub for MacBook SHP00019', $hub->name_en);
        $this->assertNotEmpty($hub->description_en);
        $this->assertSame('Ports', $hub->specifications_en[0]['label']);

        $router->refresh();
        $this->assertSame('Name written by an admin', $router->name_en);
        $this->assertNotEmpty($router->description_en);

        $this->assertNull($other->refresh()->name_en);
        $this->assertSame('Cabling', $category->refresh()->name_en);
    }
}
