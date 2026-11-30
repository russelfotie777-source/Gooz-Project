<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Data fix: variants reassigned to another product (admin variant form)
 * left their images behind with the old product_id — the new product's
 * card showed no photo (cards read product.images) while its detail page
 * did (it reads variant.images), and the old product's card showed photos
 * of a variant it no longer owns. Seen live on products 394/395/396.
 * ProductVariantObserver now moves images along with the variant; this
 * repairs the rows that were already split before that.
 */
return new class extends Migration
{
    public function up(): void
    {
        $misplaced = DB::table('product_images')
            ->join('product_variants', 'product_variants.id', '=', 'product_images.product_variant_id')
            ->whereColumn('product_images.product_id', '!=', 'product_variants.product_id')
            ->get(['product_images.id', 'product_images.is_primary', 'product_variants.product_id as correct_product_id']);

        foreach ($misplaced->groupBy('correct_product_id') as $productId => $images) {
            $hasPrimary = DB::table('product_images')
                ->where('product_id', $productId)
                ->where('is_primary', true)
                ->exists();

            foreach ($images as $image) {
                $isPrimary = (bool) $image->is_primary && ! $hasPrimary;
                $hasPrimary = $hasPrimary || $isPrimary;

                DB::table('product_images')->where('id', $image->id)->update([
                    'product_id' => $productId,
                    'is_primary' => $isPrimary,
                ]);
            }
        }
    }

    public function down(): void
    {
        // Irreversible data repair — the previous (inconsistent) product_id
        // values aren't worth restoring.
    }
};
