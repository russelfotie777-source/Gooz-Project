<?php

namespace Tests\Feature;

use App\Http\Resources\ProductCardResource;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use Tests\TestCase;

// ?fields=card: the lean product list the storefront's catalogue cards use
// (ProductCardResource), and ?ids[]= to fetch several given products at once.
class ProductCardListingTest extends TestCase
{
    public function test_cards_keep_what_a_card_shows_and_drop_the_long_texts(): void
    {
        $category = Category::factory()->create();
        $product = Product::factory()->for(Brand::factory())->create([
            'description' => str_repeat('Routeur rapide et fiable. ', 40),
            'specifications' => [['label' => 'Wi-Fi', 'value' => '6']],
            'product_details' => 'Long details',
            'more_info' => 'More info',
        ]);
        $product->categories()->syncWithoutDetaching([$category->id]);
        $variant = ProductVariant::factory()->for($product)->create([
            'base_price' => 20000,
            'promo_price' => 15000,
            'is_promotion' => true,
            'cost_price' => 9000,
        ]);
        ProductImage::create([
            'product_id' => $product->id,
            'image_url' => 'https://cdn.test/products/1/large.avif',
            'thumbnail_url' => 'https://cdn.test/products/1/thumb.avif',
            'is_primary' => true,
        ]);

        $card = collect($this->getJson('/api/v1/products?fields=card')->assertOk()->json('data'))
            ->firstWhere('id', $product->id);

        $this->assertSame($product->name, $card['name']);
        $this->assertLessThanOrEqual(ProductCardResource::EXCERPT_LENGTH + 3, mb_strlen($card['description']));
        $this->assertStringStartsWith('Routeur rapide et fiable.', $card['description']);
        $this->assertSame([], $card['specifications']);
        $this->assertNull($card['product_details']);
        $this->assertNull($card['more_info']);
        $this->assertEquals(15000, $card['price_from']);
        $this->assertSame($product->brand->name, $card['brand']['name']);
        $this->assertContains($category->id, collect($card['categories'])->pluck('id'));
        $this->assertSame($variant->id, $card['variants'][0]['id']);
        $this->assertEquals(15000, $card['variants'][0]['price']);
        // One URL per photo: the thumbnail a card shows.
        $this->assertSame('https://cdn.test/products/1/thumb.avif', $card['images'][0]['image_url']);
        $this->assertNull($card['images'][0]['thumbnail_url']);
        // Internal figures never reach a card.
        $this->assertArrayNotHasKey('cost_price', $card['variants'][0]);
    }

    public function test_the_full_list_is_unchanged_without_the_parameter(): void
    {
        $product = Product::factory()->withActiveVariant()->create(['product_details' => 'Long details']);

        $entry = collect($this->getJson('/api/v1/products')->assertOk()->json('data'))->firstWhere('id', $product->id);

        $this->assertSame('Long details', $entry['product_details']);
    }

    public function test_cards_sort_and_filter_like_the_full_list(): void
    {
        $cheap = Product::factory()->withActiveVariant()->create();
        $cheap->variants()->update(['base_price' => 1000]);
        $cheap->update(['min_price' => 1000]);
        $dear = Product::factory()->withActiveVariant()->create();
        $dear->variants()->update(['base_price' => 90000]);
        $dear->update(['min_price' => 90000]);

        $ids = collect($this->getJson('/api/v1/products?fields=card&sort_by=base_price&sort_dir=asc')->json('data'))
            ->pluck('id');

        $this->assertTrue($ids->search($cheap->id) < $ids->search($dear->id));
    }

    public function test_cards_work_with_search(): void
    {
        $match = Product::factory()->withActiveVariant()->create(['name' => 'Routeur Tenda AC10']);
        Product::factory()->withActiveVariant()->create(['name' => 'Câble HDMI']);

        $ids = collect($this->getJson('/api/v1/products?fields=card&q=tenda')->assertOk()->json('data'))->pluck('id');

        $this->assertEquals([$match->id], $ids->all());
    }

    public function test_ids_fetches_just_those_products(): void
    {
        $a = Product::factory()->withActiveVariant()->create();
        $b = Product::factory()->withActiveVariant()->create();
        Product::factory()->withActiveVariant()->create();

        $ids = collect($this->getJson("/api/v1/products?fields=card&ids[]={$a->id}&ids[]={$b->id}")->json('data'))
            ->pluck('id')->sort()->values();

        $this->assertEquals(collect([$a->id, $b->id])->sort()->values(), $ids);
    }

    public function test_ids_never_reveal_a_hidden_product(): void
    {
        $hidden = Product::factory()->withActiveVariant()->create(['is_active' => false]);

        $this->assertSame([], $this->getJson("/api/v1/products?ids[]={$hidden->id}")->json('data'));
    }

    public function test_related_products_come_as_cards_on_request(): void
    {
        $category = Category::factory()->create();
        $product = Product::factory()->withActiveVariant()->create();
        $other = Product::factory()->withActiveVariant()->create(['product_details' => 'Long details']);
        $product->categories()->syncWithoutDetaching([$category->id]);
        $other->categories()->syncWithoutDetaching([$category->id]);

        $entry = collect($this->getJson("/api/v1/products/{$product->id}/related?fields=card")->assertOk()->json('data'))
            ->firstWhere('id', $other->id);

        $this->assertNull($entry['product_details']);
    }

    public function test_slugs_lists_every_visible_product_by_id_and_slug_only(): void
    {
        $visible = Product::factory()->withActiveVariant()->create(['slug' => 'routeur-tenda']);
        $hidden = Product::factory()->withActiveVariant()->create(['is_active' => false]);

        $data = collect($this->getJson('/api/v1/products/slugs')->assertOk()->json('data'));

        $this->assertContains(['id' => $visible->id, 'slug' => 'routeur-tenda'], $data->all());
        $this->assertNotContains($hidden->id, $data->pluck('id'));
    }
}
