<?php

namespace Tests\Feature;

use App\Models\RolePermission;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class GestionnaireRoleTest extends TestCase
{
    use RefreshDatabase;

    private function gestionnaire(): User
    {
        return User::factory()->create(['role' => 'gestionnaire']);
    }

    public function test_the_migration_grants_the_default_permissions(): void
    {
        $granted = RolePermission::where('role', 'gestionnaire')->pluck('permission')->sort()->values()->all();

        $expected = RolePermission::GESTIONNAIRE_DEFAULTS;
        sort($expected);

        $this->assertSame($expected, $granted);
        $this->assertContains('manage-suppliers', $granted);
    }

    public function test_a_manager_holds_every_permission_and_is_not_configurable(): void
    {
        $manager = User::factory()->create(['role' => 'manager']);

        foreach (RolePermission::ALL as $permission) {
            $this->assertTrue($manager->hasPermission($permission), $permission);
        }
        $this->assertSame(RolePermission::ALL, $manager->allPermissions());
        $this->assertNotContains('manager', RolePermission::CONFIGURABLE_ROLES);

        $this->actingAs($manager, 'sanctum')
            ->getJson('/api/v1/admin/stats/overview')
            ->assertOk()
            ->assertJsonPath('total_revenue', 0);
    }

    public function test_a_gestionnaire_reaches_the_admin_panel_and_sees_the_dashboard_without_revenue(): void
    {
        $user = $this->gestionnaire();

        $this->assertTrue($user->isAdmin());

        $this->actingAs($user, 'sanctum')
            ->getJson('/api/v1/admin/stats/overview')
            ->assertOk()
            ->assertJsonPath('total_revenue', null)
            ->assertJsonPath('average_order_value', null)
            ->assertJsonStructure(['pending_orders', 'total_orders', 'orders_today', 'low_stock', 'low_stock_total']);

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/admin/stats/low-stock')->assertOk();
    }

    public function test_a_gestionnaire_cannot_reach_finances_users_or_settings(): void
    {
        $user = $this->gestionnaire();

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/admin/stats/revenue')->assertForbidden();
        $this->actingAs($user, 'sanctum')->getJson('/api/v1/admin/stats/top-products')->assertForbidden();

        foreach (['manage-users', 'view-stats', 'manage-accounting', 'manage-coupons', 'manage-company-profile'] as $permission) {
            $this->assertFalse($user->hasPermission($permission), $permission);
        }
    }

    public function test_the_full_statistics_permission_also_opens_the_dashboard_with_revenue(): void
    {
        RolePermission::create(['role' => 'staff', 'permission' => 'view-stats']);
        $staff = User::factory()->create(['role' => 'staff']);

        $this->assertTrue($staff->hasPermission('view-dashboard'));
        $this->assertContains('view-dashboard', $staff->allPermissions());

        $this->actingAs($staff, 'sanctum')
            ->getJson('/api/v1/admin/stats/overview')
            ->assertOk()
            ->assertJsonPath('total_revenue', 0);
    }

    public function test_a_staff_without_dashboard_permission_is_refused(): void
    {
        $staff = User::factory()->create(['role' => 'staff']);

        $this->actingAs($staff, 'sanctum')->getJson('/api/v1/admin/stats/overview')->assertForbidden();
    }

    public function test_an_admin_can_create_a_gestionnaire_and_configure_its_permissions(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/role-permissions')
            ->assertOk()
            ->assertJsonFragment(['gestionnaire']);
    }
}
