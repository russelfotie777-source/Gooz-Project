<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Indexes for the storefront's hottest queries (ProductController::index):
 *
 * - products (is_active, created_at): every catalogue list filters on
 *   is_active and sorts newest first by default — the index serves both, so
 *   MySQL reads the first page in order instead of sorting every row.
 * - product_variants (product_id, is_active): "has an active variant"
 *   (visibleToShoppers) and the eager-loaded active variants of each page.
 * - product_views (product_id, created_at): the "most viewed over the last
 *   30 days" count per product (Produits populaires).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->index(['is_active', 'created_at'], 'products_active_created_index');
        });

        Schema::table('product_variants', function (Blueprint $table) {
            $table->index(['product_id', 'is_active'], 'product_variants_product_active_index');
        });

        Schema::table('product_views', function (Blueprint $table) {
            $table->index(['product_id', 'created_at'], 'product_views_product_created_index');
        });
    }

    public function down(): void
    {
        Schema::table('product_views', function (Blueprint $table) {
            $table->dropIndex('product_views_product_created_index');
        });

        Schema::table('product_variants', function (Blueprint $table) {
            $table->dropIndex('product_variants_product_active_index');
        });

        Schema::table('products', function (Blueprint $table) {
            $table->dropIndex('products_active_created_index');
        });
    }
};
