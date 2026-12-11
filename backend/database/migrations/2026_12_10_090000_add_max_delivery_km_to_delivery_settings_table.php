<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Furthest a home delivery may be from its nearest warehouse. Needed
     * since the checkout also accepts a shopper's own GPS position (when
     * their quartier isn't in the list), which can be anywhere. Null means
     * no limit, the behavior before this column existed.
     */
    public function up(): void
    {
        Schema::table('delivery_settings', function (Blueprint $table) {
            $table->decimal('max_delivery_km', 8, 2)->nullable()->after('max_fee');
        });
    }

    public function down(): void
    {
        Schema::table('delivery_settings', function (Blueprint $table) {
            $table->dropColumn('max_delivery_km');
        });
    }
};
