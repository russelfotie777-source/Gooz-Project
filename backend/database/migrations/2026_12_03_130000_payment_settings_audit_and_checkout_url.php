<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A payment page URL can be longer than 255 characters (Enkap's
        // carries a token); payment_attempts already stores it as text.
        Schema::table('payments', function (Blueprint $table) {
            $table->text('checkout_url')->nullable()->change();
        });

        // Who switched the active aggregator, shown in the admin.
        Schema::table('payment_settings', function (Blueprint $table) {
            $table->foreignId('updated_by')->nullable()->after('active_provider')->constrained('users')->nullOnDelete();
        });

        // Every switch, for the admin's history: which aggregator took the
        // payments, when, decided by whom.
        Schema::create('payment_provider_switches', function (Blueprint $table) {
            $table->id();
            $table->string('from_provider', 20)->nullable();
            $table->string('to_provider', 20);
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
        });

        // The single settings row, created here rather than on the first
        // request — two first requests at once could each create one.
        if (! DB::table('payment_settings')->exists()) {
            DB::table('payment_settings')->insert([
                'active_provider' => 'enkap',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_provider_switches');

        Schema::table('payment_settings', function (Blueprint $table) {
            $table->dropConstrainedForeignId('updated_by');
        });

        Schema::table('payments', function (Blueprint $table) {
            $table->string('checkout_url')->nullable()->change();
        });
    }
};
