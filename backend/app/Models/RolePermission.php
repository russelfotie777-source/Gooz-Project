<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class RolePermission extends Model
{
    /**
     * Every named permission gated behind Gate::define() in
     * AppServiceProvider. Kept as a single source of truth so the admin
     * endpoint can validate against it and Gate::define() can loop over it
     * instead of repeating one closure per permission.
     */
    public const ALL = [
        'manage-products',
        'manage-orders',
        'manage-deliveries',
        'moderate-reviews',
        'manage-users',
        'manage-coupons',
        'view-stats',
        // Operational dashboard only: orders in progress, order totals,
        // low-stock alerts — no revenue and no reports (those stay behind
        // view-stats, which also implies this one, see User::hasPermission()).
        'view-dashboard',
        'manage-warehouses',
        'manage-suppliers',
        'manage-stock-adjustments',
        'view-inventory-ledger',
        'manage-delivery-settings',
        'manage-cart-settings',
        'manage-neighborhoods',
        'manage-homepage-sections',
        'manage-accounting',
        'manage-company-profile',
        'manage-announcements',
        // Blog articles (Gestion de contenu > Blog).
        'manage-articles',
        'manage-app-promo',
        'manage-homepage-ads',
        'manage-payment-settings',
    ];

    /**
     * Roles whose access can be restricted through the role-permissions
     * screen. admin/super_admin/manager always have full access (see
     * User::hasPermission()) so they're deliberately not configurable here
     * — that would risk an admin locking themselves out.
     */
    public const CONFIGURABLE_ROLES = ['gestionnaire', 'staff', 'stagiaire', 'comptable'];

    /**
     * Default permissions of the gestionnaire (store operations manager):
     * more than staff, less than manager — runs the catalogue, orders,
     * deliveries and stock day to day and sees the operational dashboard,
     * but no finances (revenue, reports, accounting), users, coupons or
     * site settings. Suppliers included. Still editable from the Roles & Permissions screen.
     */
    public const GESTIONNAIRE_DEFAULTS = [
        'view-dashboard',
        'manage-products',
        'manage-orders',
        'manage-deliveries',
        'moderate-reviews',
        'manage-warehouses',
        'manage-suppliers',
        'manage-stock-adjustments',
        'view-inventory-ledger',
    ];

    protected $fillable = [
        'role',
        'permission',
    ];
}
