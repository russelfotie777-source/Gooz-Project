<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * English version of a brand's introduction (shown at the top of the
     * brand page and used as its meta description); `description` is the
     * French one. The English page shows description_en only, never the
     * French text.
     */
    public function up(): void
    {
        Schema::table('brands', function (Blueprint $table) {
            $table->text('description_en')->nullable()->after('description');
        });
    }

    public function down(): void
    {
        Schema::table('brands', function (Blueprint $table) {
            $table->dropColumn('description_en');
        });
    }
};
