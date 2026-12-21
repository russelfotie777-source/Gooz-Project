<?php

namespace App\Providers;

use App\Models\ProductVariant;
use App\Models\RolePermission;
use App\Models\User;
use App\Observers\ProductVariantObserver;
use App\Services\Campay\CampayGateway;
use App\Services\Enkap\EnkapGateway;
use App\Services\Payments\PaymentGatewayManager;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // Every payment aggregator the admin can choose from, in the order
        // the admin lists them — see PaymentGatewayManager. A new one is a
        // PaymentGateway class added here (plus its webhook route).
        $this->app->tag([EnkapGateway::class, CampayGateway::class], 'payment.gateways');
        $this->app->when(PaymentGatewayManager::class)->needs('$gateways')->giveTagged('payment.gateways');
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        foreach (RolePermission::ALL as $permission) {
            Gate::define($permission, fn (User $user) => $user->hasPermission($permission));
        }

        // Any staff role, whatever its permissions (e.g. its own
        // notification bell).
        Gate::define('access-admin', fn (User $user) => $user->isAdmin());

        ProductVariant::observe(ProductVariantObserver::class);

        // Keyed by phone+IP, not just IP: a blanket per-IP limit would let
        // one attacker lock out every other customer behind the same NAT/
        // office network, while keying by phone alone would let an
        // attacker rotate IPs to keep hammering one account. Credential
        // stuffing against a single phone number is the actual threat this
        // guards against — see routes/api.php's `throttle:login`.
        RateLimiter::for('login', function (Request $request) {
            $phone = (string) $request->input('phone');

            return Limit::perMinute(5)->by($phone.'|'.$request->ip());
        });

        // Spam/abuse prevention on account creation — looser than login
        // (this isn't guarding a secret, just discouraging mass signups
        // from one source) and per-IP only, since there's no existing
        // account identifier to key on yet.
        RateLimiter::for('register', function (Request $request) {
            return Limit::perMinute(10)->by($request->ip());
        });

        // Global backstop on every /api/v1/* route (see bootstrap/app.php) —
        // keyed by IP rather than the authenticated user, since this runs as
        // part of the global 'api' middleware group, before route-level
        // auth:sanctum resolves $request->user(). Endpoints like
        // /checkout, /products and /cart/items had no throttle at all
        // before this; the tighter per-action limiters above still apply on
        // top of it.
        RateLimiter::for('api', function (Request $request) {
            // Payment aggregators' callbacks get their own, wider bucket: a
            // Campay callback refused with a 429 is never sent again, and
            // sharing the shoppers' bucket (one IP behind a proxy, polling
            // every few seconds while they confirm a payment) could do just
            // that. They're authenticated by signature/token, cheap to refuse.
            if ($request->is('api/*/webhooks/*')) {
                return Limit::perMinute(600)->by('webhooks:'.$request->ip());
            }

            return Limit::perMinute(120)->by($request->ip());
        });
    }
}
