<?php

namespace App\Http\Middleware;

use App\Support\PublicResponseCache;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Empties the public catalogue cache (CachePublicResponse) after any
 * successful change made through a staff route — every admin route is
 * guarded by a `can:` permission. Broader on purpose than the storefront
 * revalidation calls (RevalidateFrontendCache), which some admin screens
 * don't make (announcements, homepage ads and sections, app promo...): a
 * change in the admin must show up on the next request, whatever screen it
 * came from. Shoppers' own writes (cart, orders, view pings) don't flush,
 * or the cache would be emptied all day long.
 */
class FlushPublicCacheAfterStaffWrite
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        if (! $request->isMethodSafe() && $response->isSuccessful() && $this->isStaffRoute($request)) {
            PublicResponseCache::flush();
        }

        return $response;
    }

    private function isStaffRoute(Request $request): bool
    {
        $route = $request->route();
        if (! $route || ! is_object($route)) {
            return false;
        }

        foreach ($route->gatherMiddleware() as $middleware) {
            if (is_string($middleware) && Str::startsWith($middleware, 'can:')) {
                return true;
            }
        }

        return false;
    }
}
