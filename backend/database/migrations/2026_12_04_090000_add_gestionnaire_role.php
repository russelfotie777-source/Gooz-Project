<?php

use App\Models\RolePermission;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * New staff role "gestionnaire" (between staff and manager), with its
     * default permissions. The manager needs no rows: it holds every
     * permission (User::FULL_ACCESS_ROLES).
     */
    public function up(): void
    {
        // ENUM is MySQL-specific DDL — no-op under SQLite (test suite), same
        // pattern as 2026_09_03_233049_add_comptable_role_to_users_table.php.
        if (DB::connection()->getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE users MODIFY role ENUM('customer', 'admin', 'delivery', 'stagiaire', 'staff', 'gestionnaire', 'manager', 'super_admin', 'comptable') NOT NULL DEFAULT 'customer'");
        }

        $now = now();
        $rows = collect(RolePermission::GESTIONNAIRE_DEFAULTS)
            ->map(fn (string $permission) => ['role' => 'gestionnaire', 'permission' => $permission])
            ->map(fn (array $row) => $row + ['created_at' => $now, 'updated_at' => $now])
            ->all();

        // Idempotent: never duplicates a permission already granted.
        foreach ($rows as $row) {
            DB::table('role_permissions')->updateOrInsert(
                ['role' => $row['role'], 'permission' => $row['permission']],
                ['created_at' => $row['created_at'], 'updated_at' => $row['updated_at']]
            );
        }
    }

    public function down(): void
    {
        DB::table('role_permissions')->where('role', 'gestionnaire')->delete();
        DB::table('role_permissions')->where('permission', 'view-dashboard')->delete();
        DB::statement("UPDATE users SET role = 'staff' WHERE role = 'gestionnaire'");

        if (DB::connection()->getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE users MODIFY role ENUM('customer', 'admin', 'delivery', 'stagiaire', 'staff', 'manager', 'super_admin', 'comptable') NOT NULL DEFAULT 'customer'");
        }
    }
};
