<?php

namespace App\Http\Middleware;

use App\Support\PublicResponseCache;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

/**
 * Caches the public catalogue endpoints (products, categories, banners...),
 * which return the same JSON to every visitor:
 *
 * - in Redis for $seconds: a repeat request skips the database queries and
 *   the JSON serialization entirely. Emptied as soon as the admin changes
 *   something (PublicResponseCache::flush, called by RevalidateFrontendCache),
 *   so the TTL only bounds what the admin doesn't touch (stock moved by an
 *   order, view counts) — the same 60 s the storefront itself caches for.
 * - in the shopper's browser (private, max-age + ETag): the storefront's
 *   in-browser requests (search suggestions, category filters and pages,
 *   recently viewed...) are answered instantly when repeated, and a
 *   revalidation after that costs a bodyless 304 instead of the full JSON.
 *
 * "private" on purpose, never "public"/s-maxage: these responses carry a
 * per-Origin CORS header, and a shared cache (Cloudflare) that ignores
 * Vary: Origin would hand one site's header to another.
 *
 * A request with a token is passed through untouched: one endpoint
 * (homepage-sections) answers differently to a logged-in shopper.
 */
class CachePublicResponse
{
    public function handle(Request $request, Closure $next, string $seconds = '60'): Response
    {
        $ttl = max(1, (int) $seconds);

        if (! $request->isMethod('GET') || $request->headers->has('Authorization')) {
            return $next($request);
        }

        $key = PublicResponseCache::key($request->getPathInfo(), $request->query());
        $cached = Cache::get($key);

        if (is_array($cached) && isset($cached['body'], $cached['type'])) {
            $response = response($cached['body'], 200, ['Content-Type' => $cached['type']]);
            $response->headers->set('X-Cache', 'HIT');
        } else {
            $response = $next($request);

            if ($response->getStatusCode() !== 200) {
                return $response;
            }

            $body = $response->getContent();
            if (is_string($body)) {
                Cache::put($key, [
                    'body' => $body,
                    'type' => $response->headers->get('Content-Type', 'application/json'),
                ], $ttl);
            }
            $response->headers->set('X-Cache', 'MISS');
        }

        $response->headers->set('Cache-Control', "private, max-age={$ttl}");
        $response->setEtag(md5((string) $response->getContent()));
        $response->isNotModified($request);

        return $response;
    }
}
