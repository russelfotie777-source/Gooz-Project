<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Which app a push token belongs to: the shop (customer notifications:
     * order status, price drops...) or the admin panel (staff alerts). A
     * staff member who also shops must not get "new order" alerts on the
     * shop, nor their own order updates on the admin. Existing tokens all
     * come from the shop.
     */
    public function up(): void
    {
        Schema::table('device_tokens', function (Blueprint $table) {
            $table->string('app', 20)->default('storefront')->after('platform');
            $table->index(['user_id', 'app']);
        });
    }

    public function down(): void
    {
        Schema::table('device_tokens', function (Blueprint $table) {
            $table->dropIndex(['user_id', 'app']);
            $table->dropColumn('app');
        });
    }
};
