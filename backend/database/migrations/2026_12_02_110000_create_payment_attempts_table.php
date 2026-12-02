<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// Every transaction ever started with an aggregator for a payment, not just
// the latest one. A retry used to overwrite payments.transaction_reference,
// so if the shopper then also confirmed the PREVIOUS prompt / payment page,
// that money arrived for a reference nothing pointed to any more: the
// webhook found no payment, the order stayed unpaid and the shopper could
// pay a second time. Keeping every attempt lets status checks and webhooks
// see all of them (see PaymentGatewayManager::refresh()).
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payment_attempts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('payment_id')->constrained()->cascadeOnDelete();
            $table->string('provider', 20);
            $table->string('merchant_reference')->nullable()->index();
            $table->string('transaction_reference')->nullable();
            $table->text('checkout_url')->nullable();
            // Same vocabulary as payments.payment_status.
            $table->string('status', 20)->default('en_attente');
            $table->string('provider_status')->nullable();
            $table->timestamps();

            // One row per aggregator transaction: recording the same attempt
            // twice (a retried request) can never create a duplicate.
            $table->unique(['provider', 'transaction_reference']);
        });

        // The current transaction of every existing payment becomes its first
        // attempt, so payments already in flight keep being tracked.
        DB::table('payments')
            ->whereNotNull('transaction_reference')
            ->orderBy('id')
            ->each(function (object $payment) {
                DB::table('payment_attempts')->insert([
                    'payment_id' => $payment->id,
                    'provider' => $payment->provider ?? 'enkap',
                    'merchant_reference' => $payment->merchant_reference,
                    'transaction_reference' => $payment->transaction_reference,
                    'checkout_url' => $payment->checkout_url,
                    'status' => $payment->payment_status,
                    'provider_status' => $payment->provider_status,
                    'created_at' => $payment->updated_at,
                    'updated_at' => $payment->updated_at,
                ]);
            });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_attempts');
    }
};
