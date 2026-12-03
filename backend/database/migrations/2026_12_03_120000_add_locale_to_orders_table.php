<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// The language the shopper placed the order in ("fr" / "en"): where the
// card payment page sends them back (/en/checkout/retour-paiement instead
// of always /fr/...) and the language of the aggregator's payment page.
// Null for orders placed before, or by a client that doesn't send it: fr.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->string('locale', 5)->nullable()->after('status');
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropColumn('locale');
        });
    }
};
