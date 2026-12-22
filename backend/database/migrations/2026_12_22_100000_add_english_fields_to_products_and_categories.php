<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * English version of the shopper-facing product and category texts, for
     * the /en pages. Empty = not translated yet: the English page then shows
     * the French text and declares the French page as its canonical URL, so
     * search engines never index a French page labelled as English.
     */
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->string('name_en')->nullable()->after('name');
            $table->text('description_en')->nullable()->after('description');
            $table->string('meta_description_en', 300)->nullable()->after('meta_description');
            $table->json('specifications_en')->nullable()->after('specifications');
            $table->text('product_details_en')->nullable()->after('product_details');
            $table->text('more_info_en')->nullable()->after('more_info');
        });

        Schema::table('categories', function (Blueprint $table) {
            $table->string('name_en')->nullable()->after('name');
        });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->dropColumn([
                'name_en',
                'description_en',
                'meta_description_en',
                'specifications_en',
                'product_details_en',
                'more_info_en',
            ]);
        });

        Schema::table('categories', function (Blueprint $table) {
            $table->dropColumn('name_en');
        });
    }
};
