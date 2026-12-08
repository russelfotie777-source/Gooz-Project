<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use App\Models\Warehouse;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AdminLowStockAlertTest extends TestCase
{
    use RefreshDatabase;

    private function overview(): array
    {
        $admin = User::factory()->create(['role' => 'admin']);

        return $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/stats/overview')
            ->assertOk()
            ->json();
    }

    private function variant(string $productName, bool $productActive = true, bool $variantActive = true): ProductVariant
    {
        $product = Product::factory()->create(['name' => $productName, 'is_active' => $productActive]);

        return ProductVariant::factory()->create(['product_id' => $product->id, 'is_active' => $variantActive]);
    }

    private function stock(ProductVariant $variant, Warehouse $warehouse, int $available, int $reserved = 0): void
    {
        Stock::factory()->create([
            'product_id' => $variant->product_id,
            'product_variant_id' => $variant->id,
            'warehouse_id' => $warehouse->id,
            'quantity_available' => $available,
            'quantity_reserved' => $reserved,
        ]);
    }

    public function test_a_variant_never_stocked_is_reported_out_of_stock(): void
    {
        $this->variant('Jamais stocké');

        $data = $this->overview();

        $this->assertSame(1, $data['out_of_stock_total']);
        $this->assertSame('Jamais stocké', $data['low_stock'][0]['product_name']);
        $this->assertSame(0, $data['low_stock'][0]['quantity_available']);
        $this->assertNull($data['low_stock'][0]['warehouse_name']);
    }

    public function test_stock_is_summed_over_warehouses_minus_reservations(): void
    {
        $a = Warehouse::factory()->create();
        $b = Warehouse::factory()->create();

        $plenty = $this->variant('Bien stocké');
        $this->stock($plenty, $a, 3);
        $this->stock($plenty, $b, 4);

        $low = $this->variant('Presque vide');
        $this->stock($low, $a, 10, 8);

        $names = collect($this->overview()['low_stock'])->pluck('quantity_available', 'product_name');

        $this->assertFalse($names->has('Bien stocké'));
        $this->assertSame(2, $names['Presque vide']);
    }

    public function test_inactive_products_and_variants_are_ignored(): void
    {
        $this->variant('Produit désactivé', productActive: false);
        $this->variant('Variante désactivée', variantActive: false);

        $data = $this->overview();

        $this->assertSame(0, $data['low_stock_total']);
        $this->assertSame([], $data['low_stock']);
    }

    public function test_the_total_counts_every_alert_beyond_the_listed_ones(): void
    {
        foreach (range(1, 12) as $i) {
            $this->variant("Produit {$i}");
        }

        $data = $this->overview();

        $this->assertSame(12, $data['low_stock_total']);
        $this->assertCount(10, $data['low_stock']);
    }

    public function test_the_full_alert_list_is_paginated_and_searchable(): void
    {
        foreach (range(1, 12) as $i) {
            $this->variant("Câble {$i}");
        }
        $neverStocked = $this->variant('Routeur jamais stocké');
        $admin = User::factory()->create(['role' => 'admin']);

        $page2 = $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/stats/low-stock?per_page=5&page=2')
            ->assertOk();
        $page2->assertJsonPath('meta.total', 13)
            ->assertJsonPath('meta.last_page', 3)
            ->assertJsonPath('out_of_stock_total', 13)
            ->assertJsonCount(5, 'data');

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/stats/low-stock?q=routeur')
            ->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.variant_id', $neverStocked->id)
            ->assertJsonPath('data.0.product_id', $neverStocked->product_id)
            ->assertJsonPath('data.0.quantity_available', 0);
    }
}
