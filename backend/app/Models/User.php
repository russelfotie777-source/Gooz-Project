<?php

namespace App\Models;

use App\Notifications\ResetPasswordNotification;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

#[Fillable(['name', 'phone', 'email', 'recovery_email', 'avatar', 'password', 'firebase_uid', 'auth_provider'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable, SoftDeletes;

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'password' => 'hashed',
            'is_active' => 'boolean',
            'status_changed_at' => 'datetime',
            'phone_verified_at' => 'datetime',
        ];
    }

    /**
     * Roles that hold every permission, including ones added later. The
     * manager is the store's super user, so it is one of them. None of
     * these can be restricted from the Roles & Permissions screen.
     */
    public const FULL_ACCESS_ROLES = ['admin', 'super_admin', 'manager'];

    /** Every role that reaches the admin panel (see isAdmin()). */
    public const STAFF_ROLES = ['admin', 'super_admin', 'manager', 'gestionnaire', 'staff', 'stagiaire', 'comptable'];

    /**
     * True for every staff role that should reach the admin panel at all.
     * What each of those roles can actually *do* once inside is decided by
     * hasPermission() below.
     */
    public function isAdmin(): bool
    {
        return in_array($this->role, self::STAFF_ROLES, true);
    }

    /**
     * admin/super_admin/manager always pass — restricting them via the
     * role-permissions screen would risk locking every admin out at once.
     * Other staff roles (gestionnaire/staff/stagiaire/comptable) are checked against the
     * role_permissions table, defaulting to no access until granted.
     */
    public function hasPermission(string $permission): bool
    {
        if (in_array($this->role, self::FULL_ACCESS_ROLES, true)) {
            return true;
        }

        if (! $this->isAdmin()) {
            return false;
        }

        // Whoever may see the full statistics may see the dashboard too.
        $accepted = $permission === 'view-dashboard' ? ['view-dashboard', 'view-stats'] : [$permission];

        return RolePermission::where('role', $this->role)->whereIn('permission', $accepted)->exists();
    }

    /**
     * Every permission this user actually holds — used by the admin frontend
     * to hide sidebar links the user can't use, instead of letting them
     * click through to a page that fails to load.
     *
     * @return list<string>
     */
    public function allPermissions(): array
    {
        if (in_array($this->role, self::FULL_ACCESS_ROLES, true)) {
            return RolePermission::ALL;
        }

        if (! $this->isAdmin()) {
            return [];
        }

        $permissions = RolePermission::where('role', $this->role)->pluck('permission')->all();

        if (in_array('view-stats', $permissions, true) && ! in_array('view-dashboard', $permissions, true)) {
            $permissions[] = 'view-dashboard';
        }

        return $permissions;
    }

    public function carts(): HasMany
    {
        return $this->hasMany(Cart::class);
    }

    public function orders(): HasMany
    {
        return $this->hasMany(Order::class);
    }

    public function deviceTokens(): HasMany
    {
        return $this->hasMany(DeviceToken::class);
    }

    public function statusHistories(): HasMany
    {
        return $this->hasMany(UserStatusHistory::class)->latest();
    }

    public function tickets(): HasMany
    {
        return $this->hasMany(Ticket::class)->latest();
    }

    public function addresses(): HasMany
    {
        return $this->hasMany(Address::class)->latest();
    }

    public function userNotifications(): HasMany
    {
        return $this->hasMany(UserNotification::class)->latest();
    }

    public function favorites(): HasMany
    {
        return $this->hasMany(Favorite::class)->latest();
    }

    /**
     * Laravel's password-reset broker (Password::sendResetLink/reset) uses
     * this to decide both where to email the reset link and which column
     * the reset_tokens row is keyed on. `email` is the Firebase-account
     * identifier (see the class docblock on the recovery_email migration);
     * for a phone+password account the only meaningful recovery contact is
     * recovery_email, so this overrides the trait's default ($this->email).
     */
    public function getEmailForPasswordReset(): string
    {
        return $this->recovery_email ?? '';
    }

    /**
     * Default Illuminate\Auth\Notifications\ResetPassword builds a link to
     * a Laravel route this app doesn't have (the frontend is a separate
     * Next.js app) — send the app's own notification instead, which links
     * to NEXT_PUBLIC_SITE_URL's /reinitialiser-mot-de-passe page.
     */
    public function sendPasswordResetNotification($token): void
    {
        $this->notify(new ResetPasswordNotification($token, $this->phone));
    }

    /**
     * Notifiable's own default routes every mail notification through
     * `email` — the Firebase-account column, null for every phone+password
     * account this notification actually targets. Route this one specific
     * notification through recovery_email instead; everything else keeps
     * the default `email` routing.
     *
     * @return array<int, string>|string
     */
    public function routeNotificationForMail(object $notification): array|string
    {
        if ($notification instanceof ResetPasswordNotification) {
            return $this->recovery_email ?? [];
        }

        return $this->email ?? [];
    }
}
