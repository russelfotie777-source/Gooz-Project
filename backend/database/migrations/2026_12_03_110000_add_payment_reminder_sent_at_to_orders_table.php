<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// When the shopper was last reminded that their unpaid online order is
// about to expire (orders:expire-unpaid) — so it's sent once per payment
// activity, not every 5 minutes. See ExpireUnpaidOrders.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->timestamp('payment_reminder_sent_at')->nullable()->after('review_requested_at');
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropColumn('payment_reminder_sent_at');
        });
    }
};
