<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Every banner image of the site becomes manageable from the admin
     * (Banner::LOCATIONS: the homepage strips, promo carousel, wide and deal
     * banners... used to be hardcoded in the frontend). location and
     * link_type become plain strings, validated against the model's
     * constants, instead of MySQL ENUMs that needed a migration for every
     * new slot. Plus an optional phone-sized image per banner.
     */
    public function up(): void
    {
        Schema::table('banners', function (Blueprint $table) {
            $table->string('location', 40)->default('homepage')->change();
            $table->string('link_type', 20)->default('external')->change();
            $table->string('mobile_image')->nullable()->after('image');
        });
    }

    public function down(): void
    {
        Schema::table('banners', function (Blueprint $table) {
            $table->dropColumn('mobile_image');
        });
    }
};
