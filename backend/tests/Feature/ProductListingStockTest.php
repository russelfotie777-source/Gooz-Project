<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use Tests\TestCase;

// with_stock=1 on the product listing — read by the Google Merchant Center
// feed (frontend app/feeds/google-merchant.xml) for each variant's
// availability.
class ProductListingStockTest extends TestCase
{
    public function test_listing_leaves_stock_out_by_default(): void
    {
        $product = Product::factory()->withActiveVariant()->create();

        $entry = collect($this->getJson('/api/v1/products')->assertOk()->json('data'))->firstWhere('id', $product->id);

        $this->assertArrayNotHasKey('stock_quantity', $entry);
        $this->assertArrayNotHasKey('stock_quantity', $entry['variants'][0]);
    }

    public function test_with_stock_gives_each_variant_its_available_quantity(): void
    {
        $product = Product::factory()->create();
        $inStock = ProductVariant::factory()->for($product)->create();
        $soldOut = ProductVariant::factory()->for($product)->create();
        Stock::factory()->create([
            'product_id' => $product->id,
            'product_variant_id' => $inStock->id,
            'quantity_available' => 7,
            'quantity_reserved' => 2,
        ]);
        Stock::factory()->create([
            'product_id' => $product->id,
            'product_variant_id' => $soldOut->id,
            'quantity_available' => 3,
            'quantity_reserved' => 3,
        ]);

        $entry = collect($this->getJson('/api/v1/products?with_stock=1')->assertOk()->json('data'))
            ->firstWhere('id', $product->id);
        $variants = collect($entry['variants'])->keyBy('id');

        $this->assertSame(5, $entry['stock_quantity']);
        $this->assertSame(5, $variants[$inStock->id]['stock_quantity']);
        $this->assertSame(0, $variants[$soldOut->id]['stock_quantity']);
    }
}
