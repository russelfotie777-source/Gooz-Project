<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Money that needs a human: collected twice for one order, received for an
// order already cancelled, or an order cancelled after being paid. These
// used to exist only as a Log::critical line nobody was alerted to — the
// refund depended on someone reading the server logs. Listed in the admin
// ("Incidents de paiement") until someone marks them handled. See
// App\Models\PaymentIncident.
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payment_incidents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('payment_id')->constrained()->cascadeOnDelete();
            $table->foreignId('order_id')->constrained()->cascadeOnDelete();
            $table->string('type', 40);
            $table->decimal('amount', 15, 2);
            $table->json('details')->nullable();
            $table->timestamp('resolved_at')->nullable();
            $table->foreignId('resolved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('resolution_note')->nullable();
            $table->timestamps();

            // One incident per payment and kind: recording it again (a
            // webhook redelivered, a re-check) updates it — and reopens it
            // if more money arrived after it was handled.
            $table->unique(['payment_id', 'type']);
            $table->index(['resolved_at', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_incidents');
    }
};
