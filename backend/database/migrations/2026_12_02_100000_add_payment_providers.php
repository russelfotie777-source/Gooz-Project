<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// Several payment aggregators side by side (Maviance/Enkap, Campay), with
// the active one switchable from the admin — see
// App\Services\Payments\PaymentGatewayManager.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('payments', function (Blueprint $table) {
            // Which aggregator handled THIS payment. Status checks and
            // webhooks always go back to it, even after the admin switched
            // the active aggregator — only new payments use the new one.
            $table->string('provider', 20)->nullable()->after('payment_method')->index();
            // Mobile money number the payment request was sent to (Campay
            // pushes the confirmation prompt straight to that phone), which
            // may differ from the delivery contact number.
            $table->string('payment_phone', 20)->nullable()->after('provider');
        });

        // Every online payment so far went through Enkap.
        DB::table('payments')->where('payment_method', 'mobile_money')->update(['provider' => 'enkap']);

        Schema::create('payment_settings', function (Blueprint $table) {
            $table->id();
            $table->string('active_provider', 20)->default('enkap');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_settings');

        Schema::table('payments', function (Blueprint $table) {
            $table->dropIndex(['provider']);
            $table->dropColumn(['provider', 'payment_phone']);
        });
    }
};
