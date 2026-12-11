<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * max_delivery_km now bounds only home deliveries to a GPS position /
     * map pin (not listed quartiers), around Douala (config
     * delivery.gps_zone). Was left empty (no limit) when added: GPS delivery
     * is meant for Douala only, so 20 km is set (Douala from Bonabéri to
     * PK21 and Japoma, not Edéa), unless an admin already chose a value.
     */
    public function up(): void
    {
        DB::table('delivery_settings')->whereNull('max_delivery_km')->update(['max_delivery_km' => 20]);
    }

    public function down(): void
    {
        // Data only: the earlier "no limit" can't be told apart from a value
        // an admin may have set since.
    }
};
